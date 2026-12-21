import { randomUUID } from "crypto";
import { GoogleGenAI } from "@google/genai";
import {
  buildBulkTemplatePlan,
  mergePersonaVariantImages,
  resolveTemplatePromptHint,
  PERSONA_EMOTION_KO_TO_EN,
  type BulkImageTemplateKey,
  type BulkPersonaTarget,
  type BulkPersonaTemplatePlan,
  type PersonaBulkGenderOption,
  type PersonaImagesConfig,
} from "../../shared/personaImageTemplates";
import { storage } from "../storage";
import { fileManager } from "./fileManager";
import { mediaStorage } from "./mediaStorage";
import { trackImageUsage } from "./aiUsageTracker";
import { getModelForFeature } from "./aiServiceFactory";
import { assertSafePathSegment } from "../utils/htmlEscape";

export const BULK_EMOTION_DESCRIPTIONS: Record<string, { english: string; description: string }> = {
  "중립": { english: "neutral", description: "neutral, calm, composed" },
  "기쁨": { english: "joy", description: "joyful, happy, smiling broadly" },
  "슬픔": { english: "sad", description: "sad, downcast, melancholic" },
  "분노": { english: "angry", description: "angry, frustrated, upset" },
  "놀람": { english: "surprise", description: "surprised, amazed, astonished" },
  "호기심": { english: "curious", description: "curious, interested, intrigued" },
  "불안": { english: "anxious", description: "anxious, worried, concerned" },
  "단호": { english: "determined", description: "determined, firm, resolute" },
  "실망": { english: "disappointed", description: "disappointed, let down, discouraged" },
  "당혹": { english: "confused", description: "confused, bewildered, perplexed" },
};

export type BulkPersonaJobItemStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "partial"
  | "failed"
  | "cancelled";

export type BulkPersonaJobStatus =
  | "running"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export interface BulkPersonaFailedEmotion {
  emotion: string;
  error: string;
}

export interface BulkPersonaImageJobItem {
  key: string;
  personaId: string;
  mbti: string;
  gender: "male" | "female";
  status: BulkPersonaJobItemStatus;
  totalImages: number;
  completedImages: number;
  failedImages: number;
  hasBase: boolean;
  missingEmotionsKo: string[];
  diversityPresetLabelKo?: string;
  currentStep?: string;
  failedEmotions: BulkPersonaFailedEmotion[];
  generatedBasePath?: string;
  generatedExpressions?: Record<string, string>;
  error?: string;
}

export interface BulkPersonaImageJob {
  id: string;
  templateKey: BulkImageTemplateKey;
  genderOption: PersonaBulkGenderOption;
  regenerateAll: boolean;
  imageModel: string;
  estimatedCostPerImageUsd: number;
  totalEstimatedCostUsd: number;
  status: BulkPersonaJobStatus;
  createdAt: string;
  startedAt: string;
  finishedAt?: string;
  createdByUserId?: string;
  totalItems: number;
  completedItems: number;
  succeededItems: number;
  failedItems: number;
  totalImages: number;
  generatedImages: number;
  failedImages: number;
  cancelRequested: boolean;
  items: BulkPersonaImageJobItem[];
}

export interface BulkPersonaImageJobDeps {
  getAllPersonas: () => Promise<any[]>;
  getPersona: (personaId: string) => Promise<any | undefined>;
  updatePersonaImages: (personaId: string, images: PersonaImagesConfig) => Promise<void>;
  getImageModel: () => Promise<string>;
  generateBaseImageDataUrl: (params: {
    model: string;
    prompt: string;
  }) => Promise<string>;
  generateExpressionImageDataUrl: (params: {
    model: string;
    baseImageBase64: string;
    prompt: string;
  }) => Promise<string>;
  savePersonaImage: (
    dataUrl: string,
    personaId: string,
    emotion: string,
    gender: "male" | "female",
    templateKey: string,
    generationId?: string,
  ) => Promise<{ imagePath: string }>;
  readImageBuffer: (storageKey: string) => Promise<Buffer | null>;
  trackUsage: (params: {
    model: string;
    provider: "gemini";
    userId?: string;
    metadata?: Record<string, any>;
  }) => Promise<void> | void;
  buildBasePrompt: (
    mbti: string,
    gender: string,
    personalityTraits: string[],
    imageStyle: string,
    appearanceHint?: string,
  ) => string;
  buildExpressionPrompt: (
    mbti: string,
    gender: string,
    personalityTraits: string[],
    imageStyle: string,
    emotionDescription: string,
  ) => string;
  pacingDelayMs: number;
}

const JOB_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_STORED_JOBS = 20;

function extractInlineImageDataUrl(result: any): string | null {
  const parts = result?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (part?.inlineData?.data && part?.inlineData?.mimeType) {
      return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
    }
  }
  return null;
}

function formatGenerationError(err: any): string {
  const raw = typeof err?.message === "string" ? err.message : String(err || "알 수 없는 오류");
  if (raw.includes("quota") || err?.status === 429) {
    return "API 요청 한도(429) 초과 — 잠시 후 실패 항목을 재시도해주세요.";
  }
  if (raw.toLowerCase().includes("safety") || raw.toLowerCase().includes("policy")) {
    return "콘텐츠 안전 정책에 의해 차단되었습니다.";
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}...` : raw;
}

export function createDefaultBulkDeps(prompts: {
  buildBasePrompt: BulkPersonaImageJobDeps["buildBasePrompt"];
  buildExpressionPrompt: BulkPersonaImageJobDeps["buildExpressionPrompt"];
}): BulkPersonaImageJobDeps {
  return {
    getAllPersonas: () => fileManager.getAllMBTIPersonas(),
    getPersona: async (personaId: string) => {
      const dbPersona = await storage.getMbtiPersona(personaId);
      if (dbPersona) return dbPersona;
      const all = await fileManager.getAllMBTIPersonas();
      return all.find((p: any) => p.id === personaId);
    },
    updatePersonaImages: async (personaId: string, images: PersonaImagesConfig) => {
      await storage.updateMbtiPersona(personaId, { images: images as any });
    },
    getImageModel: () => getModelForFeature("image"),
    generateBaseImageDataUrl: async ({ model, prompt }) => {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
      const result = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      });
      const dataUrl = extractInlineImageDataUrl(result);
      if (!dataUrl) {
        throw new Error("Gemini API 응답에서 이미지 데이터를 찾을 수 없습니다.");
      }
      return dataUrl;
    },
    generateExpressionImageDataUrl: async ({ model, baseImageBase64, prompt }) => {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
      const result = await ai.models.generateContent({
        model,
        contents: [{
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/png", data: baseImageBase64 } },
            { text: prompt },
          ],
        }],
      });
      const dataUrl = extractInlineImageDataUrl(result);
      if (!dataUrl) {
        throw new Error("Gemini API 응답에서 표정 이미지 데이터를 찾을 수 없습니다.");
      }
      return dataUrl;
    },
    savePersonaImage: (dataUrl, personaId, emotion, gender, templateKey, generationId) =>
      mediaStorage.savePersonaImage(dataUrl, personaId, emotion, gender, templateKey, generationId),
    readImageBuffer: (storageKey) => mediaStorage.readImageBuffer(storageKey),
    trackUsage: (params) => trackImageUsage(params),
    buildBasePrompt: prompts.buildBasePrompt,
    buildExpressionPrompt: prompts.buildExpressionPrompt,
    pacingDelayMs: 400,
  };
}

export class BulkPersonaImageJobManager {
  private jobs = new Map<string, BulkPersonaImageJob>();
  private runningPromise: Promise<void> | null = null;

  constructor(private deps: BulkPersonaImageJobDeps) {}

  private pruneOldJobs(): void {
    const now = Date.now();
    for (const [id, job] of Array.from(this.jobs.entries())) {
      if (job.status !== "running" && job.finishedAt) {
        if (now - new Date(job.finishedAt).getTime() > JOB_TTL_MS) {
          this.jobs.delete(id);
        }
      }
    }
    if (this.jobs.size > MAX_STORED_JOBS) {
      const sorted = Array.from(this.jobs.values())
        .filter((j) => j.status !== "running")
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const old of sorted.slice(0, this.jobs.size - MAX_STORED_JOBS)) {
        this.jobs.delete(old.id);
      }
    }
  }

  getRunningJob(): BulkPersonaImageJob | null {
    for (const job of Array.from(this.jobs.values())) {
      if (job.status === "running") return job;
    }
    return null;
  }

  getLatestJob(): BulkPersonaImageJob | null {
    this.pruneOldJobs();
    const running = this.getRunningJob();
    if (running) return running;
    const all = Array.from(this.jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return all[0] ?? null;
  }

  getJob(jobId: string): BulkPersonaImageJob | null {
    return this.jobs.get(jobId) ?? null;
  }

  cancelJob(jobId: string): BulkPersonaImageJob | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    if (job.status === "running") {
      job.cancelRequested = true;
    }
    return job;
  }

  async waitForIdle(): Promise<void> {
    if (this.runningPromise) {
      await this.runningPromise;
    }
  }

  async buildPlan(params: {
    templateKey: BulkImageTemplateKey;
    gender: PersonaBulkGenderOption;
    targets?: readonly BulkPersonaTarget[] | null;
    regenerateAll?: boolean;
  }): Promise<BulkPersonaTemplatePlan & { imageModel: string }> {
    const [personas, imageModel] = await Promise.all([
      this.deps.getAllPersonas(),
      this.deps.getImageModel(),
    ]);

    const plan = buildBulkTemplatePlan({
      personas,
      templateKey: params.templateKey,
      genderOption: params.gender,
      targets: params.targets,
      regenerateAll: params.regenerateAll,
    });

    return {
      ...plan,
      imageModel,
    };
  }

  async startJob(params: {
    templateKey: BulkImageTemplateKey;
    gender: PersonaBulkGenderOption;
    targets?: readonly BulkPersonaTarget[] | null;
    regenerateAll?: boolean;
    userId?: string;
  }): Promise<{ job: BulkPersonaImageJob | null; plan: BulkPersonaTemplatePlan & { imageModel: string }; alreadyRunningJobId?: string }> {
    this.pruneOldJobs();

    const active = this.getRunningJob();
    if (active) {
      const plan = await this.buildPlan(params);
      return { job: null, plan, alreadyRunningJobId: active.id };
    }

    const plan = await this.buildPlan(params);
    if (plan.totalImagesToGenerate === 0 || plan.pendingItems.length === 0) {
      return { job: null, plan };
    }

    const nowIso = new Date().toISOString();
    const job: BulkPersonaImageJob = {
      id: randomUUID(),
      templateKey: plan.templateKey,
      genderOption: plan.genderOption,
      regenerateAll: plan.regenerateAll,
      imageModel: plan.imageModel,
      estimatedCostPerImageUsd: plan.estimatedCostPerImageUsd,
      totalEstimatedCostUsd: plan.totalEstimatedCostUsd,
      status: "running",
      createdAt: nowIso,
      startedAt: nowIso,
      createdByUserId: params.userId,
      totalItems: plan.pendingItems.length,
      completedItems: 0,
      succeededItems: 0,
      failedItems: 0,
      totalImages: plan.totalImagesToGenerate,
      generatedImages: 0,
      failedImages: 0,
      cancelRequested: false,
      items: plan.pendingItems.map((item) => ({
        key: item.key,
        personaId: item.personaId,
        mbti: item.mbti,
        gender: item.gender,
        status: "pending",
        totalImages: item.missingImageCount,
        completedImages: 0,
        failedImages: 0,
        hasBase: item.hasBase,
        missingEmotionsKo: [...item.missingEmotionsKo],
        diversityPresetLabelKo: item.diversityPresetLabelKo,
        failedEmotions: [],
      })),
    };

    this.jobs.set(job.id, job);
    this.runningPromise = this.runJob(job).finally(() => {
      this.runningPromise = null;
    });

    return { job, plan };
  }

  private async runJob(job: BulkPersonaImageJob): Promise<void> {
    try {
      for (const item of job.items) {
        if (job.cancelRequested) {
          item.status = "cancelled";
          item.currentStep = undefined;
          continue;
        }
        await this.processItem(job, item);
      }

      if (job.cancelRequested) {
        for (const item of job.items) {
          if (item.status === "pending") {
            item.status = "cancelled";
          }
        }
        job.status = "cancelled";
      } else if (job.failedItems > 0 || job.failedImages > 0) {
        job.status = "completed_with_errors";
      } else {
        job.status = "completed";
      }
    } catch (err) {
      console.error("[BulkPersonaImageJob] Unexpected job error:", err);
      job.status = "completed_with_errors";
    } finally {
      job.finishedAt = new Date().toISOString();
    }
  }

  private async processItem(job: BulkPersonaImageJob, item: BulkPersonaImageJobItem): Promise<void> {
    item.status = "running";
    const { personaId, gender, mbti } = item;
    const templateKey = job.templateKey;

    try {
      assertSafePathSegment(personaId, "persona ID");
      assertSafePathSegment(gender, "gender");
      assertSafePathSegment(templateKey, "template key");

      const personaRecord = await this.deps.getPersona(personaId);
      if (!personaRecord) {
        throw new Error(`페르소나(${personaId})를 찾을 수 없습니다.`);
      }

      const personalityTraits: string[] =
        personaRecord.personalityTraits || personaRecord.personality_traits || [];
      const existingImages: PersonaImagesConfig = (personaRecord.images || {}) as PersonaImagesConfig;
      const existingVariant = existingImages.variants?.[templateKey];
      const imageStyle = existingVariant?.style || existingImages.style || "";
      const resolvedAppearanceHint = resolveTemplatePromptHint({
        templateKey,
        personaId,
        gender,
        appearanceHint: job.regenerateAll ? undefined : existingVariant?.appearanceHint,
      });

      let baseReady = item.hasBase;
      const newlyGeneratedExpressions: Record<string, string> = {};

      // Step 1: Generate base (neutral) image if missing
      if (!baseReady) {
        if (job.cancelRequested) {
          item.status = "cancelled";
          item.currentStep = undefined;
          return;
        }
        item.currentStep = "기본(중립) 이미지 생성 중";
        try {
          const basePrompt = this.deps.buildBasePrompt(
            mbti,
            gender,
            personalityTraits,
            imageStyle,
            resolvedAppearanceHint,
          );
          const dataUrl = await this.deps.generateBaseImageDataUrl({
            model: job.imageModel,
            prompt: basePrompt,
          });
          const { imagePath } = await this.deps.savePersonaImage(
            dataUrl,
            personaId,
            "neutral",
            gender,
            templateKey,
            job.regenerateAll ? job.id : undefined,
          );

          await this.deps.trackUsage({
            model: job.imageModel,
            provider: "gemini",
            userId: job.createdByUserId,
            metadata: {
              type: "persona-bulk-template-base",
              jobId: job.id,
              personaId,
              mbti,
              gender,
              templateKey,
            },
          });

          item.generatedBasePath = imagePath;
          if (!job.regenerateAll) {
            const latestPersona = await this.deps.getPersona(personaId);
            const merged = mergePersonaVariantImages(
              latestPersona?.images as PersonaImagesConfig | undefined,
              templateKey,
              gender,
              {
                base: imagePath,
                appearanceHint: resolvedAppearanceHint || undefined,
              },
            );
            await this.deps.updatePersonaImages(personaId, merged);
          }

          baseReady = true;
          item.hasBase = true;
          item.completedImages += 1;
          job.generatedImages += 1;

          if (this.deps.pacingDelayMs > 0 && item.missingEmotionsKo.length > 0 && !job.cancelRequested) {
            await new Promise((r) => setTimeout(r, this.deps.pacingDelayMs));
          }
        } catch (baseErr: any) {
          const msg = formatGenerationError(baseErr);
          item.error = msg;
          item.failedEmotions.push({ emotion: "중립", error: msg });
          item.failedImages += item.totalImages;
          job.failedImages += item.totalImages;
          item.status = "failed";
          item.currentStep = undefined;
          job.failedItems += 1;
          job.completedItems += 1;
          return;
        }
      }

      // Step 2: Generate missing expressions using the template's base (neutral) image
      if (item.missingEmotionsKo.length > 0) {
        const storageKey = item.generatedBasePath
          || `personas/${personaId}/templates/${templateKey}/${gender}/neutral.webp`;
        const baseBuffer = await this.deps.readImageBuffer(storageKey);

        if (!baseBuffer) {
          const msg = `기본(중립) 이미지(${storageKey})를 불러올 수 없습니다.`;
          item.error = msg;
          for (const emotionKo of item.missingEmotionsKo) {
            item.failedEmotions.push({ emotion: emotionKo, error: msg });
          }
          item.failedImages += item.missingEmotionsKo.length;
          job.failedImages += item.missingEmotionsKo.length;
          item.status = item.completedImages > 0 ? "partial" : "failed";
          item.currentStep = undefined;
          job.failedItems += 1;
          job.completedItems += 1;
          return;
        }

        const baseImageBase64 = baseBuffer.toString("base64");
        try {
          for (let i = 0; i < item.missingEmotionsKo.length; i++) {
            const emotionKo = item.missingEmotionsKo[i];
            if (job.cancelRequested) {
              break;
            }
            const emotionInfo = BULK_EMOTION_DESCRIPTIONS[emotionKo];
            if (!emotionInfo) continue;

            item.currentStep = `${emotionKo} 표정 생성 중`;
            try {
              const exprPrompt = this.deps.buildExpressionPrompt(
                mbti,
                gender,
                personalityTraits,
                imageStyle,
                emotionInfo.description,
              );
              const dataUrl = await this.deps.generateExpressionImageDataUrl({
                model: job.imageModel,
                baseImageBase64,
                prompt: exprPrompt,
              });
              const { imagePath } = await this.deps.savePersonaImage(
                dataUrl,
                personaId,
                emotionKo,
                gender,
                templateKey,
                job.regenerateAll ? job.id : undefined,
              );

              await this.deps.trackUsage({
                model: job.imageModel,
                provider: "gemini",
                userId: job.createdByUserId,
                metadata: {
                  type: "persona-bulk-template-expression",
                  jobId: job.id,
                  personaId,
                  mbti,
                  gender,
                  emotion: PERSONA_EMOTION_KO_TO_EN[emotionKo] || emotionInfo.english,
                  templateKey,
                },
              });

              newlyGeneratedExpressions[emotionKo] = imagePath;
              item.completedImages += 1;
              job.generatedImages += 1;
            } catch (exprErr: any) {
              const msg = formatGenerationError(exprErr);
              item.failedEmotions.push({ emotion: emotionKo, error: msg });
              item.failedImages += 1;
              job.failedImages += 1;
            }

            if (this.deps.pacingDelayMs > 0 && i < item.missingEmotionsKo.length - 1 && !job.cancelRequested) {
              await new Promise((r) => setTimeout(r, this.deps.pacingDelayMs));
            }
          }
        } finally {
          item.generatedExpressions = { ...newlyGeneratedExpressions };
          // Preserve the existing partial-generation behavior for missing-only jobs.
          if (!job.regenerateAll && Object.keys(newlyGeneratedExpressions).length > 0) {
            const latestPersona = await this.deps.getPersona(personaId);
            const merged = mergePersonaVariantImages(
              latestPersona?.images as PersonaImagesConfig | undefined,
              templateKey,
              gender,
              {
                expressions: newlyGeneratedExpressions,
                appearanceHint: resolvedAppearanceHint || undefined,
              },
            );
            await this.deps.updatePersonaImages(personaId, merged);
          }
        }
      }

      item.currentStep = undefined;
      if (
        job.regenerateAll &&
        item.failedEmotions.length === 0 &&
        item.generatedBasePath &&
        Object.keys(newlyGeneratedExpressions).length === item.missingEmotionsKo.length
      ) {
        const latestPersona = await this.deps.getPersona(personaId);
        const merged = mergePersonaVariantImages(
          latestPersona?.images as PersonaImagesConfig | undefined,
          templateKey,
          gender,
          {
            base: item.generatedBasePath,
            expressions: newlyGeneratedExpressions,
            appearanceHint: resolvedAppearanceHint || undefined,
            replaceGender: true,
          },
        );
        await this.deps.updatePersonaImages(personaId, merged);
      }

      if (job.cancelRequested && item.completedImages + item.failedImages < item.totalImages) {
        item.status = "cancelled";
      } else if (item.failedEmotions.length === 0) {
        item.status = "succeeded";
        job.succeededItems += 1;
      } else if (item.completedImages > 0) {
        item.status = "partial";
        item.error = `${item.failedEmotions.length}개 표정 생성 실패`;
        job.failedItems += 1;
      } else {
        item.status = "failed";
        item.error = item.failedEmotions[0]?.error || "이미지 생성 실패";
        job.failedItems += 1;
      }
      job.completedItems += 1;
    } catch (err: any) {
      const msg = formatGenerationError(err);
      item.error = msg;
      item.status = item.completedImages > 0 ? "partial" : "failed";
      item.currentStep = undefined;
      const remaining = Math.max(0, item.totalImages - item.completedImages - item.failedImages);
      item.failedImages += remaining;
      job.failedImages += remaining;
      job.failedItems += 1;
      job.completedItems += 1;
    }
  }
}

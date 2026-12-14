import "dotenv/config";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { and, asc, eq } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { z } from "zod";
import { mapAssessmentScenarioPackageV1 } from "../shared/contentxAdapter";
import {
  assessmentScenarioPackageV1Schema,
  type AssessmentScenarioPackageV1,
} from "../shared/schema/contentx";
import { categories, companies, organizations, scenarios } from "../shared/schema";
import { storage } from "../server/storage";
import { db } from "../server/storage/db";

export const APPROVED_LOCALES = ["ko", "en", "zh", "ja"] as const;
export type ApprovedLocale = (typeof APPROVED_LOCALES)[number];

export const DEFAULT_RC2_ZIP_PATH =
  "attached_assets/RoleplayX-Solutions-RC2_1797249927787.zip";
export const TARGET_COMPANY_NAME = "인재개발원";
export const TARGET_ORGANIZATION_NAME = "온보딩스쿨";
export const TARGET_CATEGORY_NAME = "RoleplayX Solutions";
export const TARGET_CATEGORY_DESCRIPTION = "RoleplayX 산업·직무 실습 시나리오";

const manifestItemSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,80}$/),
  package: z.string().regex(/^packages\/[a-z0-9-]+\.json$/),
  sourceLocale: z.string().min(2).max(10),
});

const briefTupleSchema = z.tuple([
  z.string().trim().min(1),
  z.string().trim().min(1),
  z.string().trim().min(1),
]);

const publicBriefItemSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,80}$/),
  locales: z.object({
    ko: briefTupleSchema,
    en: briefTupleSchema,
    zh: briefTupleSchema,
    ja: briefTupleSchema,
  }),
});

export interface Rc2LoadedItem {
  key: string;
  packagePath: string;
  sourcePackage: AssessmentScenarioPackageV1;
  sourceContentDigest: string;
  briefs: Record<ApprovedLocale, [string, string, string]>;
}

export interface SolutionApprovalEntry {
  key: string;
  scenarioId: string;
  versionId: string;
  languages: ApprovedLocale[];
}

export interface Rc2ImportSummary {
  companyId: string;
  organizationId: string;
  categoryId: string;
  categoryCreated: boolean;
  totalPackages: number;
  newlyImportedCount: number;
  reusedExistingCount: number;
  publicUpdatedCount: number;
  translationsUpsertedCount: number;
  approvals: SolutionApprovalEntry[];
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .filter(key => object[key] !== undefined)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function computeContentDigest(sourcePackage: AssessmentScenarioPackageV1): string {
  const digestInput = {
    ...sourcePackage,
    provenance: {
      ...sourcePackage.provenance,
      contentHash: undefined,
    },
  };
  return createHash("sha256").update(canonicalJson(digestInput)).digest("hex");
}

function readZipJson(entries: Record<string, Uint8Array>, entryName: string): unknown {
  const bytes = entries[entryName];
  if (!bytes) {
    throw new Error(`Required RC2 archive entry not found: ${entryName}`);
  }
  return JSON.parse(strFromU8(bytes));
}

export async function loadRc2Archive(zipPath: string = DEFAULT_RC2_ZIP_PATH): Promise<Rc2LoadedItem[]> {
  const archiveBytes = await readFile(zipPath);
  const entries = unzipSync(new Uint8Array(archiveBytes));

  // Only read manifest.json, public-briefs.json, and packages/*.json.
  // Internal reviewer files (review.md, calibration.txt) are never read or persisted.
  const manifest = z.array(manifestItemSchema).min(1).parse(readZipJson(entries, "manifest.json"));
  const publicBriefs = z.array(publicBriefItemSchema).min(1).parse(readZipJson(entries, "public-briefs.json"));
  const briefsByKey = new Map(publicBriefs.map(item => [item.key, item.locales]));

  const items: Rc2LoadedItem[] = [];
  for (const entry of manifest) {
    const rawPkg = readZipJson(entries, entry.package);
    const sourcePackage = assessmentScenarioPackageV1Schema.parse(rawPkg);
    const sourceContentDigest = computeContentDigest(sourcePackage);

    if (sourcePackage.provenance.contentHash !== sourceContentDigest) {
      throw new Error(
        `Content hash mismatch for ${entry.key}: expected ${sourcePackage.provenance.contentHash}, got ${sourceContentDigest}`,
      );
    }

    if (sourcePackage.scenarios.length !== 1 || sourcePackage.scenarios[0].key !== entry.key) {
      throw new Error(`Unexpected scenario layout in ${entry.package} for key ${entry.key}`);
    }

    const evaluation = sourcePackage.scenarios[0].evaluation;
    const requiredMap = new Map(
      (evaluation.requiredDimensions ?? []).map(dim => [dim.key, dim.minScore]),
    );
    if (
      evaluation.dimensions.length !== 5 ||
      evaluation.passThreshold !== 70 ||
      requiredMap.get("ownership") !== 60 ||
      requiredMap.get("actionPlan") !== 60
    ) {
      throw new Error(`Evaluation rubric contract mismatch for ${entry.key}`);
    }

    const briefs = briefsByKey.get(entry.key);
    if (!briefs) {
      throw new Error(`Missing public briefs for scenario key: ${entry.key}`);
    }

    items.push({
      key: entry.key,
      packagePath: entry.package,
      sourcePackage,
      sourceContentDigest,
      briefs,
    });
  }

  return items;
}

export async function ensureSolutionsCategory(): Promise<{
  companyId: string;
  organizationId: string;
  categoryId: string;
  created: boolean;
}> {
  const [company] = await db
    .select()
    .from(companies)
    .where(and(eq(companies.name, TARGET_COMPANY_NAME), eq(companies.isActive, true)))
    .limit(1);

  if (!company) {
    throw new Error(`Active company not found: ${TARGET_COMPANY_NAME}`);
  }

  const [organization] = await db
    .select()
    .from(organizations)
    .where(
      and(
        eq(organizations.companyId, company.id),
        eq(organizations.name, TARGET_ORGANIZATION_NAME),
        eq(organizations.isActive, true),
      ),
    )
    .limit(1);

  if (!organization) {
    throw new Error(
      `Active organization not found: ${TARGET_COMPANY_NAME} > ${TARGET_ORGANIZATION_NAME}`,
    );
  }

  const existingCategories = await db
    .select()
    .from(categories)
    .where(eq(categories.organizationId, organization.id))
    .orderBy(asc(categories.order), asc(categories.createdAt));

  const existing = existingCategories.find(cat => cat.name === TARGET_CATEGORY_NAME);
  if (existing) {
    if (!existing.isActive) {
      await db
        .update(categories)
        .set({ isActive: true, updatedAt: new Date() })
        .where(eq(categories.id, existing.id));
    }
    return {
      companyId: company.id,
      organizationId: organization.id,
      categoryId: existing.id,
      created: false,
    };
  }

  const nextOrder =
    existingCategories.reduce((max, cat) => Math.max(max, cat.order ?? 0), -1) + 1;

  const [createdCategory] = await db
    .insert(categories)
    .values({
      organizationId: organization.id,
      name: TARGET_CATEGORY_NAME,
      description: TARGET_CATEGORY_DESCRIPTION,
      order: nextOrder,
      isActive: true,
    })
    .returning();

  return {
    companyId: company.id,
    organizationId: organization.id,
    categoryId: createdCategory.id,
    created: true,
  };
}

export async function importRoleplayxSolutionsRc2(
  zipPath: string = DEFAULT_RC2_ZIP_PATH,
): Promise<Rc2ImportSummary> {
  const items = await loadRc2Archive(zipPath);
  const target = await ensureSolutionsCategory();

  let newlyImportedCount = 0;
  let reusedExistingCount = 0;
  let publicUpdatedCount = 0;
  let translationsUpsertedCount = 0;
  const approvals: SolutionApprovalEntry[] = [];

  for (const item of items) {
    const mappedPackage = mapAssessmentScenarioPackageV1(item.sourcePackage);
    const importResult = await storage.importContentXPackage({
      organizationId: target.organizationId,
      categoryId: target.categoryId,
      package: mappedPackage,
      sourceContentDigest: item.sourceContentDigest,
      publishedBy: null,
    });

    if (importResult.imported) {
      newlyImportedCount += 1;
    } else {
      reusedExistingCount += 1;
    }

    const importedScenario = importResult.scenarios.find(
      row => row.sourceScenarioKey === item.key,
    );
    if (!importedScenario) {
      throw new Error(`Imported scenario result missing for key: ${item.key}`);
    }

    const [currentScenario] = await db
      .select({ id: scenarios.id, isPublic: scenarios.isPublic })
      .from(scenarios)
      .where(eq(scenarios.id, importedScenario.scenarioId))
      .limit(1);

    if (!currentScenario) {
      throw new Error(`Scenario row not found after import: ${importedScenario.scenarioId}`);
    }

    if (currentScenario.isPublic !== true) {
      await db
        .update(scenarios)
        .set({ isPublic: true, updatedAt: new Date() })
        .where(eq(scenarios.id, importedScenario.scenarioId));
      publicUpdatedCount += 1;
    }

    const sourceScenario = item.sourcePackage.scenarios[0];
    const koPlayerRole = `${sourceScenario.context.playerRole.position} (${sourceScenario.context.playerRole.department})`;

    for (const locale of APPROVED_LOCALES) {
      const [title, background, objective] = item.briefs[locale];
      const description = `${background} ${objective}`;
      const isOriginal = locale === "ko";

      await storage.upsertScenarioTranslation({
        scenarioId: importedScenario.scenarioId,
        sourceLocale: "ko",
        locale,
        isOriginal,
        title,
        description,
        situation: background,
        timeline: isOriginal ? sourceScenario.context.timeline : null,
        stakes: objective,
        playerRole: isOriginal ? koPlayerRole : null,
        objectives: [objective],
        successCriteriaOptimal: isOriginal ? sourceScenario.successCriteria.optimal : null,
        successCriteriaGood: isOriginal ? sourceScenario.successCriteria.good : null,
        successCriteriaAcceptable: isOriginal ? sourceScenario.successCriteria.acceptable : null,
        successCriteriaFailure: isOriginal ? sourceScenario.successCriteria.failure : null,
        skills: isOriginal ? sourceScenario.competencies : null,
        isMachineTranslated: false,
        isReviewed: true,
      });
      translationsUpsertedCount += 1;
    }

    approvals.push({
      key: item.key,
      scenarioId: importedScenario.scenarioId,
      versionId: importedScenario.scenarioVersionId,
      languages: [...APPROVED_LOCALES],
    });
  }

  return {
    companyId: target.companyId,
    organizationId: target.organizationId,
    categoryId: target.categoryId,
    categoryCreated: target.created,
    totalPackages: items.length,
    newlyImportedCount,
    reusedExistingCount,
    publicUpdatedCount,
    translationsUpsertedCount,
    approvals,
  };
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const args = process.argv.slice(2);
  const approvalsOnly = args.includes("--approvals-only");
  const zipPathArg = args.find(arg => !arg.startsWith("--"));

  importRoleplayxSolutionsRc2(zipPathArg ?? DEFAULT_RC2_ZIP_PATH)
    .then(summary => {
      if (approvalsOnly) {
        console.log(JSON.stringify(summary.approvals));
      } else {
        console.log(JSON.stringify(summary, null, 2));
      }
      process.exit(0);
    })
    .catch(error => {
      console.error("[importRoleplayxSolutionsRc2] Failed:", error);
      process.exit(1);
    });
}

import * as fs from "node:fs";
import * as path from "node:path";
import type { MbtiPersona, Scenario } from "@shared/schema";

export type ReferencedMedia = {
  owner: string;
  field: string;
  key: string;
  localSourcePath: string | null;
};

export type MediaPreflightResult = ReferencedMedia & {
  existsInPublicStorage: boolean;
  sourceAvailable: boolean;
};

export type MediaPreflightReportFormat = "json" | "csv";

const MEDIA_PREFLIGHT_REPORT_COLUMNS = [
  "owner",
  "field",
  "key",
  "existsInPublicStorage",
  "localSourcePath",
  "sourceAvailable",
] as const;

function escapeCsvValue(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function formatMediaPreflightReport(
  results: MediaPreflightResult[],
  format: MediaPreflightReportFormat,
): string {
  if (format === "json") {
    return `${JSON.stringify(results, null, 2)}\n`;
  }

  const rows = results.map((result) =>
    MEDIA_PREFLIGHT_REPORT_COLUMNS.map((column) => {
      const value = result[column];
      return escapeCsvValue(value === null ? "" : String(value));
    }).join(","),
  );
  return [MEDIA_PREFLIGHT_REPORT_COLUMNS.join(","), ...rows].join("\n") + "\n";
}

function objectKeyFromReference(reference: unknown): string | null {
  if (typeof reference !== "string" || !reference.trim()) return null;
  const value = reference.trim();
  if (/^[a-z][a-z\d+.-]*:/i.test(value) && !value.startsWith("/")) return null;
  const pathValue = value.split(/[?#]/, 1)[0].replace(/^\/+/, "");
  return pathValue || null;
}

function localSourceForKey(key: string, rootDirectory: string): string | null {
  let relativePath: string | null = null;
  if (key.startsWith("scenarios/images/")) {
    relativePath = key.slice("scenarios/images/".length);
    rootDirectory = path.join(rootDirectory, "scenarios", "images");
  } else if (key.startsWith("scenarios/videos/")) {
    relativePath = key.slice("scenarios/videos/".length);
    rootDirectory = path.join(rootDirectory, "scenarios", "videos");
  } else if (key.startsWith("personas/")) {
    relativePath = key.slice("personas/".length);
    rootDirectory = path.join(rootDirectory, "attached_assets", "personas");
  }

  if (!relativePath) return null;
  const resolvedRoot = path.resolve(rootDirectory);
  const resolvedSource = path.resolve(resolvedRoot, relativePath);
  if (resolvedSource !== resolvedRoot && !resolvedSource.startsWith(`${resolvedRoot}${path.sep}`)) {
    return null;
  }
  return resolvedSource;
}

export function collectReferencedMedia(
  scenarios: Pick<Scenario, "id" | "image" | "introVideoUrl">[],
  personas: Pick<MbtiPersona, "id" | "images">[],
  rootDirectory = process.cwd(),
): ReferencedMedia[] {
  const references: ReferencedMedia[] = [];
  const addReference = (owner: string, field: string, value: unknown) => {
    const key = objectKeyFromReference(value);
    if (!key) return;
    references.push({
      owner,
      field,
      key,
      localSourcePath: localSourceForKey(key, rootDirectory),
    });
  };

  for (const scenario of scenarios) {
    addReference(`scenario ${scenario.id}`, "image", scenario.image);
    addReference(`scenario ${scenario.id}`, "introVideoUrl", scenario.introVideoUrl);
  }
  for (const persona of personas) {
    const images = persona.images;
    if (!images || typeof images !== "object") continue;
    addReference(`persona ${persona.id}`, "images.base", images.base);
    addReference(`persona ${persona.id}`, "images.style", images.style);
    for (const gender of ["male", "female"] as const) {
      const expressions = images[gender]?.expressions;
      if (!expressions || typeof expressions !== "object") continue;
      for (const [expression, reference] of Object.entries(expressions)) {
        addReference(`persona ${persona.id}`, `images.${gender}.expressions.${expression}`, reference);
      }
    }
  }
  return references;
}

export async function auditReferencedMedia(
  references: ReferencedMedia[],
  publicObjectExists: (key: string) => Promise<boolean>,
  fileExists: (filePath: string) => boolean = fs.existsSync,
  concurrency = 8,
): Promise<MediaPreflightResult[]> {
  const checkedKeys = new Map<string, Promise<boolean>>();
  const results = new Array<MediaPreflightResult>(references.length);
  let nextIndex = 0;

  const checkNext = async () => {
    while (nextIndex < references.length) {
      const index = nextIndex++;
      const reference = references[index];
      let exists = checkedKeys.get(reference.key);
      if (!exists) {
        exists = publicObjectExists(reference.key);
        checkedKeys.set(reference.key, exists);
      }
      const existsInPublicStorage = await exists;
      results[index] = {
        ...reference,
        existsInPublicStorage,
        sourceAvailable: reference.localSourcePath !== null && fileExists(reference.localSourcePath),
      };
    }
  };

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(Math.floor(concurrency) || 1, references.length || 1)) }, checkNext),
  );
  return results;
}

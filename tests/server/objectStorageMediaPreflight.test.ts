import { describe, expect, it, vi } from "vitest";
import {
  auditReferencedMedia,
  collectReferencedMedia,
  formatMediaPreflightReport,
} from "../../server/services/objectStorageMediaPreflight";

describe("Object Storage media preflight", () => {
  it("collects scenario images, videos, and all persona image variants with local source paths", () => {
    const references = collectReferencedMedia(
      [{
        id: "scene-1",
        image: "/scenarios/images/cover.webp?version=2",
        introVideoUrl: "/scenarios/videos/intro.webm?version=2",
      } as any],
      [{
        id: "ENFJ",
        images: {
          base: "/personas/enfj/male/neutral.webp",
          style: "",
          male: { expressions: { neutral: "/personas/enfj/male/neutral.webp" } },
          female: { expressions: { happy: "/personas/enfj/female/happy.webp" } },
        },
      } as any],
      "/workspace",
    );

    expect(references).toEqual([
      {
        owner: "scenario scene-1",
        field: "image",
        key: "scenarios/images/cover.webp",
        localSourcePath: "/workspace/scenarios/images/cover.webp",
      },
      {
        owner: "scenario scene-1",
        field: "introVideoUrl",
        key: "scenarios/videos/intro.webm",
        localSourcePath: "/workspace/scenarios/videos/intro.webm",
      },
      {
        owner: "persona ENFJ",
        field: "images.base",
        key: "personas/enfj/male/neutral.webp",
        localSourcePath: "/workspace/attached_assets/personas/enfj/male/neutral.webp",
      },
      {
        owner: "persona ENFJ",
        field: "images.male.expressions.neutral",
        key: "personas/enfj/male/neutral.webp",
        localSourcePath: "/workspace/attached_assets/personas/enfj/male/neutral.webp",
      },
      {
        owner: "persona ENFJ",
        field: "images.female.expressions.happy",
        key: "personas/enfj/female/happy.webp",
        localSourcePath: "/workspace/attached_assets/personas/enfj/female/happy.webp",
      },
    ]);
  });

  it("reports missing keys and local source availability without duplicate storage lookups", async () => {
    const publicObjectExists = vi.fn(async (key: string) => key === "personas/enfj/male/neutral.webp");
    const fileExists = vi.fn((filePath: string) =>
      filePath.endsWith("intro.webm") || filePath.endsWith("cover.webp"),
    );
    const references = collectReferencedMedia(
      [{
        id: "scene-1",
        image: "/scenarios/images/cover.webp",
        introVideoUrl: "/scenarios/videos/intro.webm",
      } as any],
      [{
        id: "ENFJ",
        images: {
          base: "/personas/enfj/male/neutral.webp",
          male: { expressions: { neutral: "/personas/enfj/male/neutral.webp" } },
        },
      } as any],
      "/workspace",
    );

    const results = await auditReferencedMedia(references, publicObjectExists, fileExists);
    expect(publicObjectExists).toHaveBeenCalledTimes(3);
    expect(results.map(({ key, existsInPublicStorage, sourceAvailable }) => ({
      key,
      existsInPublicStorage,
      sourceAvailable,
    }))).toEqual([
      { key: "scenarios/images/cover.webp", existsInPublicStorage: false, sourceAvailable: true },
      { key: "scenarios/videos/intro.webm", existsInPublicStorage: false, sourceAvailable: true },
      { key: "personas/enfj/male/neutral.webp", existsInPublicStorage: true, sourceAvailable: false },
      { key: "personas/enfj/male/neutral.webp", existsInPublicStorage: true, sourceAvailable: false },
    ]);
  });

  it("does not treat external URLs or unsafe local paths as local public keys", () => {
    const references = collectReferencedMedia(
      [{ id: "scene-1", introVideoUrl: "https://cdn.example.test/intro.mp4" } as any],
      [{
        id: "ENFJ",
        images: { base: "/personas/../../outside.png" },
      } as any],
      "/workspace",
    );

    expect(references).toHaveLength(1);
    expect(references[0].localSourcePath).toBeNull();
  });

  it("formats every reference and both availability statuses as JSON", () => {
    const results = [{
      owner: "scenario scene-1",
      field: "introVideoUrl",
      key: "scenarios/videos/intro.webm",
      localSourcePath: "/workspace/scenarios/videos/intro.webm",
      existsInPublicStorage: false,
      sourceAvailable: true,
    }];

    expect(JSON.parse(formatMediaPreflightReport(results, "json"))).toEqual(results);
    expect(formatMediaPreflightReport([], "json")).toBe("[]\n");
  });

  it("formats reports as escaped CSV with headers and blank paths for unavailable sources", () => {
    const report = formatMediaPreflightReport([{
      owner: 'persona "ENFJ"',
      field: "images.base",
      key: "personas/enfj,default.webp",
      localSourcePath: null,
      existsInPublicStorage: true,
      sourceAvailable: false,
    }], "csv");

    expect(report).toBe([
      "owner,field,key,existsInPublicStorage,localSourcePath,sourceAvailable",
      '"persona ""ENFJ""",images.base,"personas/enfj,default.webp",true,,false',
      "",
    ].join("\n"));
    expect(formatMediaPreflightReport([], "csv")).toBe(
      "owner,field,key,existsInPublicStorage,localSourcePath,sourceAvailable\n",
    );
  });
});

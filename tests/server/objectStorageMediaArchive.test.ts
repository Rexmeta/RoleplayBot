import { readFile, rm } from "node:fs/promises";
import { PassThrough, Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";

const { getObjectStorageClient } = vi.hoisted(() => ({
  getObjectStorageClient: vi.fn(),
}));

vi.mock("../../server/replit_integrations/object_storage/objectStorage", () => ({
  getObjectStorageClient,
}));

import {
  createObjectStorageMediaArchive,
  listObjectStorageMediaEntries,
  streamObjectStorageMediaArchive,
} from "../../server/services/objectStorageMediaArchive";

describe("Object Storage media archive", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("archives configured public and private images/videos but skips other file types", async () => {
    vi.stubEnv("PUBLIC_OBJECT_SEARCH_PATHS", "/backup-bucket/public");
    vi.stubEnv("PRIVATE_OBJECT_DIR", "/backup-bucket/private");

    const files = [
      { name: "public/scenes/photo.png", metadata: { contentType: "image/png" }, createReadStream: () => Readable.from([Buffer.from("image")]) },
      { name: "public/videos/intro.mp4", metadata: { contentType: "video/mp4" }, createReadStream: () => Readable.from([Buffer.from("video")]) },
      { name: "public/docs/guide.pdf", metadata: { contentType: "application/pdf" }, createReadStream: () => Readable.from([Buffer.from("pdf")]) },
      { name: "private/users/avatar.webp", metadata: { contentType: "image/webp" }, createReadStream: () => Readable.from([Buffer.from("private image")]) },
    ];
    const bucket = {
      getFiles: vi.fn(async ({ prefix }: { prefix: string }) => [
        files.filter((file) => file.name.startsWith(prefix)),
        {},
      ]),
    };
    getObjectStorageClient.mockReturnValue({ bucket: vi.fn(() => bucket) });

    const archive = await createObjectStorageMediaArchive();
    try {
      expect(archive.fileCount).toBe(3);
      const entries = unzipSync(new Uint8Array(await readFile(archive.archivePath)));
      expect(Object.keys(entries).sort()).toEqual([
        "private/users/avatar.webp",
        "public-1/scenes/photo.png",
        "public-1/videos/intro.mp4",
      ]);
      expect(Buffer.from(entries["public-1/scenes/photo.png"]).toString()).toBe("image");
      expect(Buffer.from(entries["private/users/avatar.webp"]).toString()).toBe("private image");
      expect(bucket.getFiles).toHaveBeenCalledTimes(2);
    } finally {
      await rm(archive.tempDirectory, { recursive: true, force: true });
    }
  });

  it("cleans up the archive when the request is cancelled during Object Storage listing", async () => {
    vi.stubEnv("PUBLIC_OBJECT_SEARCH_PATHS", "/backup-bucket/public");
    const controller = new AbortController();
    const bucket = {
      getFiles: vi.fn(() => new Promise<any>((resolve) => {
        setTimeout(() => resolve([[], {}]), 80);
      })),
    };
    getObjectStorageClient.mockReturnValue({ bucket: vi.fn(() => bucket) });

    const archivePromise = createObjectStorageMediaArchive(controller.signal);
    const abortTimer = setTimeout(() => controller.abort(), 5);
    await expect(archivePromise).rejects.toThrow("cancelled");
    clearTimeout(abortTimer);
    expect(bucket.getFiles).toHaveBeenCalledTimes(1);
  });

  it("streams a valid ZIP using prefetch for small files and direct streaming for large/unknown files", async () => {
    vi.stubEnv("PUBLIC_OBJECT_SEARCH_PATHS", "/backup-bucket/public");
    vi.stubEnv("PRIVATE_OBJECT_DIR", "");

    const files = [
      {
        name: "public/images/a.png",
        metadata: { contentType: "image/png", size: "5" },
        createReadStream: () => Readable.from([Buffer.from("img-a")]),
      },
      {
        name: "public/images/b.jpg",
        metadata: { contentType: "image/jpeg", size: "5" },
        createReadStream: () => Readable.from([Buffer.from("img-b")]),
      },
      {
        name: "public/videos/large.mp4",
        metadata: { contentType: "video/mp4", size: String(10 * 1024 * 1024) },
        createReadStream: () => Readable.from([Buffer.from("video-stream")]),
      },
    ];
    const bucket = {
      getFiles: vi.fn(async () => [files, {}]),
    };
    getObjectStorageClient.mockReturnValue({ bucket: vi.fn(() => bucket) });

    const entries = await listObjectStorageMediaEntries();
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on("data", (chunk) => chunks.push(Buffer.from(chunk)));

    const count = await streamObjectStorageMediaArchive(entries, out);
    expect(count).toBe(3);

    const unzipped = unzipSync(new Uint8Array(Buffer.concat(chunks)));
    expect(Object.keys(unzipped).sort()).toEqual([
      "public-1/images/a.png",
      "public-1/images/b.jpg",
      "public-1/videos/large.mp4",
    ]);
    expect(Buffer.from(unzipped["public-1/images/a.png"]).toString()).toBe("img-a");
    expect(Buffer.from(unzipped["public-1/images/b.jpg"]).toString()).toBe("img-b");
    expect(Buffer.from(unzipped["public-1/videos/large.mp4"]).toString()).toBe("video-stream");
  });
});

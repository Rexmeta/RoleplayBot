import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { once } from "node:events";
import type { Readable, Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { Zip, ZipPassThrough } from "fflate";
import type { File, GetFilesOptions, GetFilesResponse } from "@google-cloud/storage";
import { getObjectStorageClient } from "../replit_integrations/object_storage/objectStorage";

const IMAGE_EXTENSIONS = new Set([".avif", ".bmp", ".gif", ".heic", ".heif", ".jpeg", ".jpg", ".png", ".svg", ".tif", ".tiff", ".webp"]);
const VIDEO_EXTENSIONS = new Set([".3gp", ".avi", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".ogv", ".webm"]);

const PREFETCH_CONCURRENCY = 6;
const MAX_PREFETCH_FILE_BYTES = 4 * 1024 * 1024; // 4 MiB; larger files stream directly

type StorageLocation = { bucketName: string; prefix: string };

export type ObjectStorageMediaEntry = {
  file: File;
  archiveName: string;
  sizeBytes: number | null;
};

export type ObjectStorageMediaArchive = {
  tempDirectory: string;
  archivePath: string;
  fileCount: number;
  size: number;
};

export class NoObjectStorageMediaError extends Error {
  readonly status = 404;
  constructor() {
    super("No image or video files were found in the configured Object Storage paths.");
    this.name = "NoObjectStorageMediaError";
  }
}

function parseStorageLocation(value: string): StorageLocation | null {
  const normalized = value.trim().replace(/^gs:\/\//i, "").replace(/^\/+/, "");
  const slash = normalized.indexOf("/");
  const bucketName = slash < 0 ? normalized : normalized.slice(0, slash);
  const prefix = slash < 0 ? "" : normalized.slice(slash + 1).replace(/\/+$/, "");
  if (!bucketName || bucketName === "." || bucketName === "..") return null;
  return { bucketName, prefix };
}

function isMediaFile(filename: string, contentType: string): boolean {
  const normalizedType = contentType.toLowerCase().split(";")[0].trim();
  if (normalizedType.startsWith("image/") || normalizedType.startsWith("video/")) return true;
  const extension = posix.extname(filename).toLowerCase();
  return IMAGE_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension);
}

function safeArchivePath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .map((part) => part.replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/^\.+$/, "_"))
    .join("/");
}

function parseSizeBytes(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function configuredLocations(): Array<{ scope: string; location: StorageLocation }> {
  const publicPaths = (process.env.PUBLIC_OBJECT_SEARCH_PATHS || "")
    .split(",")
    .map((path) => path.trim())
    .filter(Boolean);
  const privatePath = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (publicPaths.length === 0 && !privatePath) {
    throw new Error("Object Storage paths are not configured.");
  }

  const locations: Array<{ scope: string; location: StorageLocation }> = [];
  publicPaths.forEach((path, index) => {
    const location = parseStorageLocation(path);
    if (!location) throw new Error("A configured public Object Storage path is invalid.");
    locations.push({ scope: `public-${index + 1}`, location });
  });
  if (privatePath) {
    const location = parseStorageLocation(privatePath);
    if (!location) throw new Error("The configured private Object Storage path is invalid.");
    locations.push({ scope: "private", location });
  }
  return locations;
}

function raceWithAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(new Error("Media backup request was cancelled."));

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("Media backup request was cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  return Promise.race([work, aborted]).finally(() => {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  });
}

async function waitForZipOutputDrain(
  getPendingDrain: () => Promise<void> | null,
  signal?: AbortSignal,
): Promise<void> {
  const pending = getPendingDrain();
  if (pending) await raceWithAbort(pending, signal);
}

export async function listObjectStorageMediaEntries(signal?: AbortSignal): Promise<ObjectStorageMediaEntry[]> {
  const locations = configuredLocations();
  if (signal?.aborted) throw new Error("Media backup request was cancelled.");

  const client = getObjectStorageClient();
  const entries: ObjectStorageMediaEntry[] = [];
  const seenObjects = new Set<string>();

  for (const { scope, location } of locations) {
    const bucket = client.bucket(location.bucketName);
    const prefix = location.prefix ? `${location.prefix}/` : "";
    let query: GetFilesOptions | undefined = { prefix, autoPaginate: false, maxResults: 500 };

    while (query) {
      if (signal?.aborted) throw new Error("Media backup request was cancelled.");
      const [files, nextQuery]: GetFilesResponse = await raceWithAbort(bucket.getFiles(query), signal);
      if (signal?.aborted) throw new Error("Media backup request was cancelled.");

      for (const file of files) {
        if (signal?.aborted) throw new Error("Media backup request was cancelled.");
        if (!file.name || file.name.endsWith("/")) continue;
        const relativePath = prefix && file.name.startsWith(prefix)
          ? file.name.slice(prefix.length)
          : file.name;
        const objectIdentity = `${location.bucketName}/${file.name}`;
        if (seenObjects.has(objectIdentity) || !isMediaFile(file.name, file.metadata?.contentType || "")) continue;

        const archiveName = safeArchivePath(`${scope}/${relativePath}`);
        if (!archiveName) continue;
        seenObjects.add(objectIdentity);
        entries.push({
          file,
          archiveName,
          sizeBytes: parseSizeBytes(file.metadata?.size),
        });
      }

      query = nextQuery?.pageToken
        ? { ...query, pageToken: nextQuery.pageToken }
        : undefined;
    }
  }

  if (entries.length === 0) throw new NoObjectStorageMediaError();
  return entries;
}

type PrefetchOutcome =
  | { ok: true; data: Uint8Array }
  | { ok: false; error: unknown };

function readSmallFileIntoBuffer(
  file: File,
  activeStreams: Set<Readable>,
  signal?: AbortSignal,
): Promise<PrefetchOutcome> {
  if (signal?.aborted) {
    return Promise.resolve({ ok: false, error: new Error("Media backup request was cancelled.") });
  }
  return new Promise<PrefetchOutcome>((resolve) => {
    const stream = file.createReadStream();
    activeStreams.add(stream);
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (outcome: PrefetchOutcome) => {
      if (settled) return;
      settled = true;
      activeStreams.delete(stream);
      resolve(outcome);
    };
    stream.on("data", (chunk: Buffer | Uint8Array | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    stream.on("error", (error) => {
      stream.destroy();
      finish({ ok: false, error });
    });
    stream.on("end", () => {
      const combined = Buffer.concat(chunks);
      finish({ ok: true, data: new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength) });
    });
  });
}

export async function streamObjectStorageMediaArchive(
  entries: ObjectStorageMediaEntry[],
  output: Writable,
  signal?: AbortSignal,
): Promise<number> {
  if (entries.length === 0) throw new NoObjectStorageMediaError();
  if (signal?.aborted) throw new Error("Media backup request was cancelled.");

  let pendingDrain: Promise<void> | null = null;
  let zipError: Error | null = null;
  const activeStreams = new Set<Readable>();

  const onAbort = () => {
    const abortError = new Error("Media backup request was cancelled.");
    activeStreams.forEach((stream) => {
      stream.destroy(abortError);
    });
    activeStreams.clear();
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const zip = new Zip((error, data, final) => {
    if (error) {
      zipError = error;
      output.destroy(error);
      return;
    }
    if (data?.length && !output.destroyed) {
      const canContinue = output.write(Buffer.from(data));
      if (!canContinue && !final && !pendingDrain) {
        pendingDrain = once(output, "drain")
          .then(() => {
            pendingDrain = null;
          })
          .catch(() => {
            pendingDrain = null;
          });
      }
    }
    if (final && !output.destroyed) {
      output.end();
    }
  });

  // Sliding prefetch window for small/medium files (images, short clips).
  const prefetched = new Map<number, Promise<PrefetchOutcome>>();
  let nextPrefetchIndex = 0;

  const canPrefetch = (entry: ObjectStorageMediaEntry): boolean =>
    entry.sizeBytes !== null && entry.sizeBytes <= MAX_PREFETCH_FILE_BYTES;

  const fillPrefetchWindow = (currentIndex: number) => {
    if (signal?.aborted) return;
    if (nextPrefetchIndex < currentIndex) nextPrefetchIndex = currentIndex;
    while (
      prefetched.size < PREFETCH_CONCURRENCY &&
      nextPrefetchIndex < entries.length &&
      nextPrefetchIndex - currentIndex < PREFETCH_CONCURRENCY * 2
    ) {
      const idx = nextPrefetchIndex++;
      if (!canPrefetch(entries[idx])) continue;
      prefetched.set(idx, readSmallFileIntoBuffer(entries[idx].file, activeStreams, signal));
    }
  };

  let fileCount = 0;
  try {
    fillPrefetchWindow(0);

    for (let i = 0; i < entries.length; i++) {
      if (signal?.aborted) throw new Error("Media backup request was cancelled.");
      if (output.destroyed) throw new Error("Media backup output stream closed.");
      if (zipError) throw zipError;

      const item = entries[i];
      const zipEntry = new ZipPassThrough(item.archiveName);
      zip.add(zipEntry);
      await waitForZipOutputDrain(() => pendingDrain, signal);

      const prefetchedPromise = prefetched.get(i);
      if (prefetchedPromise) {
        prefetched.delete(i);
        fillPrefetchWindow(i + 1);
        const outcome = await raceWithAbort(prefetchedPromise, signal);
        if (!outcome.ok) throw outcome.error;
        if (signal?.aborted) throw new Error("Media backup request was cancelled.");
        zipEntry.push(outcome.data, true);
        await waitForZipOutputDrain(() => pendingDrain, signal);
        if (zipError) throw zipError;
      } else {
        const objectStream = item.file.createReadStream();
        activeStreams.add(objectStream);
        try {
          for await (const chunk of objectStream) {
            if (signal?.aborted) throw new Error("Media backup request was cancelled.");
            zipEntry.push(new Uint8Array(chunk), false);
            await waitForZipOutputDrain(() => pendingDrain, signal);
            if (zipError) throw zipError;
          }
          zipEntry.push(new Uint8Array(0), true);
          await waitForZipOutputDrain(() => pendingDrain, signal);
          if (zipError) throw zipError;
        } catch (error) {
          objectStream.destroy();
          throw error;
        } finally {
          activeStreams.delete(objectStream);
        }
        fillPrefetchWindow(i + 1);
      }

      fileCount += 1;
    }

    zip.end();
    await raceWithAbort(finished(output), signal);
    if (zipError) throw zipError;
    return fileCount;
  } catch (error) {
    onAbort();
    zip.terminate();
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    activeStreams.forEach((stream) => {
      stream.destroy();
    });
    activeStreams.clear();
  }
}

export async function createObjectStorageMediaArchive(signal?: AbortSignal): Promise<ObjectStorageMediaArchive> {
  const entries = await listObjectStorageMediaEntries(signal);
  const tempDirectory = await mkdtemp(join(tmpdir(), "roleplayx-media-backup-"));
  const archivePath = join(tempDirectory, "object-storage-media.zip");
  const output = createWriteStream(archivePath, { mode: 0o600 });
  try {
    const fileCount = await streamObjectStorageMediaArchive(entries, output, signal);
    return {
      tempDirectory,
      archivePath,
      fileCount,
      size: (await stat(archivePath)).size,
    };
  } catch (error) {
    output.destroy();
    await rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

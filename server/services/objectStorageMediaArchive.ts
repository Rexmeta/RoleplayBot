import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { once } from "node:events";
import { finished } from "node:stream/promises";
import { Zip, ZipPassThrough } from "fflate";
import type { GetFilesOptions, GetFilesResponse } from "@google-cloud/storage";
import { getObjectStorageClient } from "../replit_integrations/object_storage/objectStorage";

const IMAGE_EXTENSIONS = new Set([".avif", ".bmp", ".gif", ".heic", ".heif", ".jpeg", ".jpg", ".png", ".svg", ".tif", ".tiff", ".webp"]);
const VIDEO_EXTENSIONS = new Set([".3gp", ".avi", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".ogv", ".webm"]);

type StorageLocation = { bucketName: string; prefix: string };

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

export async function createObjectStorageMediaArchive(signal?: AbortSignal): Promise<ObjectStorageMediaArchive> {
  const locations = configuredLocations();
  if (signal?.aborted) throw new Error("Media backup request was cancelled.");
  const tempDirectory = await mkdtemp(join(tmpdir(), "roleplayx-media-backup-"));
  const archivePath = join(tempDirectory, "object-storage-media.zip");
  const output = createWriteStream(archivePath, { mode: 0o600 });
  let pendingDrain: Promise<void> | null = null;
  let zipError: Error | null = null;
  const zip = new Zip((error, data, final) => {
    if (error) {
      zipError = error;
      output.destroy();
      return;
    }
    if (data?.length) {
      const canContinue = output.write(Buffer.from(data));
      if (!canContinue && !final && !pendingDrain) {
        pendingDrain = once(output, "drain").then(() => {
          pendingDrain = null;
        });
      }
    }
    if (final) output.end();
  });

  let fileCount = 0;
  const seenObjects = new Set<string>();
  try {
    const client = getObjectStorageClient();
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
          if (seenObjects.has(objectIdentity) || !isMediaFile(file.name, file.metadata.contentType || "")) continue;

          const archiveName = safeArchivePath(`${scope}/${relativePath}`);
          if (!archiveName) continue;
          seenObjects.add(objectIdentity);

          const entry = new ZipPassThrough(archiveName);
          zip.add(entry);
          await waitForZipOutputDrain(() => pendingDrain, signal);

          const objectStream = file.createReadStream();
          const onAbort = () => objectStream.destroy(new Error("Media backup request was cancelled."));
          signal?.addEventListener("abort", onAbort, { once: true });
          try {
            for await (const chunk of objectStream) {
              entry.push(new Uint8Array(chunk), false);
              await waitForZipOutputDrain(() => pendingDrain, signal);
              if (zipError) throw zipError;
            }
            entry.push(new Uint8Array(0), true);
            await waitForZipOutputDrain(() => pendingDrain, signal);
          } catch (error) {
            objectStream.destroy();
            throw error;
          } finally {
            signal?.removeEventListener("abort", onAbort);
          }
          fileCount += 1;
        }

        query = nextQuery?.pageToken
          ? { ...query, pageToken: nextQuery.pageToken }
          : undefined;
      }
    }

    if (fileCount === 0) throw new NoObjectStorageMediaError();
    zip.end();
    await finished(output);
    if (zipError) throw zipError;
    return {
      tempDirectory,
      archivePath,
      fileCount,
      size: (await stat(archivePath)).size,
    };
  } catch (error) {
    zip.terminate();
    output.destroy();
    await rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

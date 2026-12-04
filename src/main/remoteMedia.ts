import { open, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface TemporaryRemoteMedia {
  path: string;
  mime: string;
  cleanup: () => Promise<void>;
}

export function normalizeRemoteMediaUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extensionForMime(mime: string): string {
  const normalized = mime.split(";")[0].trim().toLowerCase();
  if (normalized === "video/quicktime") return ".mov";
  if (normalized === "video/webm") return ".webm";
  if (normalized === "image/jpeg") return ".jpg";
  if (normalized === "image/webp") return ".webp";
  if (normalized === "image/avif") return ".avif";
  if (normalized === "image/png") return ".png";
  if (normalized === "video/mp4") return ".mp4";
  return "";
}

function safeExtension(name: string, mime: string): string {
  const candidate = path.extname(path.basename(name)).toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(candidate)) return candidate;
  return extensionForMime(mime);
}

export async function downloadRemoteMediaToTemp(
  value: string,
  name: string,
  maxBytes = 1024 * 1024 * 1024
): Promise<TemporaryRemoteMedia> {
  const url = normalizeRemoteMediaUrl(value);
  if (!url) throw new Error("remote-media-invalid");
  const directory = await mkdtemp(path.join(os.tmpdir(), "scatter-remote-media-"));
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000), redirect: "follow" });
    if (!response.ok || !response.body) throw new Error("remote-media-download-failed");
    if (!normalizeRemoteMediaUrl(response.url || url)) throw new Error("remote-media-invalid");
    const headerLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(headerLength) && headerLength > maxBytes) throw new Error("remote-media-too-large");
    const extension = safeExtension(name, response.headers.get("content-type") || "");
    const outputPath = path.join(directory, "input" + extension);
    const file = await open(outputPath, "w");
    let received = 0;
    try {
      const reader = response.body.getReader();
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        if (!chunk) continue;
        received += chunk.byteLength;
        if (received > maxBytes) throw new Error("remote-media-too-large");
        let offset = 0;
        while (offset < chunk.byteLength) {
          const { bytesWritten } = await file.write(chunk, offset, chunk.byteLength - offset);
          if (bytesWritten <= 0) throw new Error("remote-media-download-failed");
          offset += bytesWritten;
        }
      }
      await file.sync();
    } finally {
      await file.close();
    }
    if (received === 0) throw new Error("remote-media-download-failed");
    return {
      path: outputPath,
      mime: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(),
      cleanup: () => rm(directory, { recursive: true, force: true })
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

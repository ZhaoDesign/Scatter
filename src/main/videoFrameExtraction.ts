import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { VideoFrameExtractionRequest, VideoFrameExtractionResult } from "../shared/types";
import { isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl, type TemporaryRemoteMedia } from "./remoteMedia";

const execFileAsync = promisify(execFile);

export async function extractVideoFirstFrame(request: VideoFrameExtractionRequest): Promise<VideoFrameExtractionResult> {
  let temporaryInput: TemporaryRemoteMedia | null = null;
  try {
  const projectRoot = path.resolve(request.projectPath);
  const remoteUrl = normalizeRemoteMediaUrl(request.inputPath);
  let inputPath: string;
  if (remoteUrl) {
    temporaryInput = await downloadRemoteMediaToTemp(remoteUrl, request.inputName || "input.mp4");
    inputPath = temporaryInput.path;
  } else {
    if (/^https?:/i.test(request.inputPath)) throw new Error("输入视频链接无效。");
    const assetsRoot = await realpath(path.join(projectRoot, ".scatter", "assets"));
    inputPath = await realpath(path.resolve(request.inputPath));
    const relativeInput = path.relative(assetsRoot, inputPath);
    if ((!relativeInput || relativeInput === ".." || relativeInput.startsWith(`..${path.sep}`) || path.isAbsolute(relativeInput))
      && !isAllowedLinkedMediaPath(inputPath)) {
      throw new Error("输入视频必须是当前 Scatter 项目内的素材文件。");
    }
  }
  const inputStats = await stat(inputPath);
  if (!inputStats.isFile()) throw new Error("输入素材不是有效的视频文件。");

  const outputPath = path.join(os.tmpdir(), `scatter-first-frame-${randomUUID()}.png`);
  try {
    await execFileAsync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", inputPath,
      "-map", "0:v:0",
      "-frames:v", "1",
      "-an",
      "-pix_fmt", "rgb24",
      "-c:v", "png",
      "-compression_level", "0",
      outputPath
    ], { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });

    const outputStats = await stat(outputPath);
    if (!outputStats.isFile() || outputStats.size === 0) throw new Error("视频没有可提取的画面。");
    const probe = await execFileAsync("ffprobe", [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=width,height",
      "-of", "json",
      outputPath
    ], { timeout: 30_000, maxBuffer: 1024 * 1024 });
    const parsed = JSON.parse(probe.stdout) as { streams?: Array<{ width?: number; height?: number }> };
    const width = parsed.streams?.[0]?.width;
    const height = parsed.streams?.[0]?.height;
    if (!width || !height) throw new Error("无法读取提取后的图片尺寸。");

    const baseName = path.basename(request.inputName || inputPath, path.extname(request.inputName || inputPath));
    const [attachment] = await saveAttachments(projectRoot, [{
      name: `${baseName}-first-frame.png`,
      mime: "image/png",
      source: "generated",
      path: outputPath
    }]);
    return { attachment, width, height };
  } catch (error) {
    if (error instanceof Error && error.message.trim()) throw error;
    throw new Error("提取视频首帧失败。");
  } finally {
    await rm(outputPath, { force: true }).catch(() => undefined);
  }
  } finally {
    await temporaryInput?.cleanup().catch(() => undefined);
  }
}

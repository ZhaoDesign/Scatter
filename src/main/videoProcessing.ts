import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AttachmentInput, StripVideoAudioRequest, StripVideoAudioResult, VideoCompressionQuality, VideoProcessingRequest, VideoProcessingResult } from "../shared/types";
import { isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl, type TemporaryRemoteMedia } from "./remoteMedia";

const execFileAsync = promisify(execFile);
const qualityCrf: Record<VideoCompressionQuality, number> = { high: 28, medium: 32, small: 38 };

async function findFfmpeg(): Promise<string> {
  const candidates = process.platform === "win32"
    ? ["ffmpeg.exe", "ffmpeg"]
    : ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg", "ffmpeg"];
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-version"], { timeout: 10_000, maxBuffer: 1024 * 1024 });
      return candidate;
    } catch {
      // Keep looking for an installed FFmpeg binary.
    }
  }
  throw new Error("未找到 FFmpeg，请安装 FFmpeg 后重试。");
}

function assertOutputSize(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 64 || height < 64 || width > 8192 || height > 8192) {
    throw new Error("输出尺寸无效，请选择 64 到 8192 像素之间的宽高。");
  }
}

export async function runVideoProcessing(request: VideoProcessingRequest): Promise<VideoProcessingResult> {
  let temporaryInput: TemporaryRemoteMedia | null = null;
  try {
  if (!request.outputVideo && !request.outputCover) throw new Error("请至少开启一个输出项。");
  assertOutputSize(request.width, request.height);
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

  const ffmpeg = await findFfmpeg();
  const id = randomUUID();
  const inputName = request.inputName || inputPath;
  const baseName = path.basename(inputName, path.extname(inputName));
  const videoPath = path.join(os.tmpdir(), `scatter-compressed-${id}.mp4`);
  const coverPath = path.join(os.tmpdir(), `scatter-cover-${id}.${request.compressCover ? "jpg" : "png"}`);

  try {
    if (request.outputVideo) {
      await execFileAsync(ffmpeg, [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", inputPath,
        "-map", "0:v:0", "-map", "0:a?",
        "-vf", `scale=${request.width}:${request.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${request.width}:${request.height},format=yuv420p,setsar=1`,
        "-c:v", "libx265", "-tag:v", "hvc1", "-preset", "medium", "-crf", String(qualityCrf[request.quality]),
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        videoPath
      ], { timeout: 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
      const outputStats = await stat(videoPath);
      if (!outputStats.isFile() || outputStats.size === 0) throw new Error("压缩视频没有成功生成。");
    }

    if (request.outputCover) {
      const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath, "-map", "0:v:0", "-frames:v", "1", "-an"];
      if (request.compressCover) {
        args.push("-vf", `scale=${request.width}:${request.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${request.width}:${request.height},setsar=1`, "-q:v", "2");
      } else {
        args.push("-pix_fmt", "rgb24", "-c:v", "png", "-compression_level", "0");
      }
      args.push(coverPath);
      await execFileAsync(ffmpeg, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
      const outputStats = await stat(coverPath);
      if (!outputStats.isFile() || outputStats.size === 0) throw new Error("首帧封面没有成功生成。");
    }

    const inputs: AttachmentInput[] = [];
    if (request.outputVideo) inputs.push({ name: `${baseName}-compressed.mp4`, mime: "video/mp4", source: "generated" as const, path: videoPath });
    if (request.outputCover) inputs.push({
      name: `${baseName}-first-frame.${request.compressCover ? "jpg" : "png"}`,
      mime: request.compressCover ? "image/jpeg" : "image/png",
      source: "generated" as const,
      path: coverPath
    });
    const saved = await saveAttachments(projectRoot, inputs);
    let index = 0;
    const video = request.outputVideo ? saved[index++] : undefined;
    const cover = request.outputCover ? saved[index] : undefined;
    return { ...(video ? { video } : {}), ...(cover ? { cover } : {}) };
  } finally {
    await Promise.all([
      rm(videoPath, { force: true }).catch(() => undefined),
      rm(coverPath, { force: true }).catch(() => undefined)
    ]);
  }
  } finally {
    await temporaryInput?.cleanup().catch(() => undefined);
  }
}

export async function stripVideoAudio(request: StripVideoAudioRequest): Promise<StripVideoAudioResult> {
  let temporaryInput: TemporaryRemoteMedia | null = null;
  let outputPath = "";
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
    const ffmpeg = await findFfmpeg();
    const id = randomUUID();
    outputPath = path.join(os.tmpdir(), `scatter-silent-${id}.mp4`);
    const baseName = path.basename(request.inputName || inputPath, path.extname(request.inputName || inputPath));
    const copyArgs = [
      "-hide_banner", "-loglevel", "error", "-y", "-i", inputPath,
      "-map", "0:v:0", "-map_metadata", "0", "-c:v", "copy", "-an", "-movflags", "+faststart", outputPath
    ];
    try {
      await execFileAsync(ffmpeg, copyArgs, { timeout: 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
      const copiedStats = await stat(outputPath);
      if (!copiedStats.isFile() || copiedStats.size === 0) throw new Error("empty-output");
    } catch {
      await rm(outputPath, { force: true }).catch(() => undefined);
      await execFileAsync(ffmpeg, [
        "-hide_banner", "-loglevel", "error", "-y", "-i", inputPath,
        "-map", "0:v:0", "-map_metadata", "0", "-c:v", "libx264", "-preset", "veryfast",
        "-crf", "18", "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", outputPath
      ], { timeout: 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
      const encodedStats = await stat(outputPath);
      if (!encodedStats.isFile() || encodedStats.size === 0) throw new Error("静音视频没有成功生成。");
    }

    const [attachment] = await saveAttachments(projectRoot, [{
      name: `${baseName || "video"}-silent.mp4`,
      mime: "video/mp4",
      source: "generated",
      path: outputPath
    }]);
    if (!attachment) throw new Error("静音视频没有成功保存。");
    return { attachment };
  } finally {
    if (outputPath) await rm(outputPath, { force: true }).catch(() => undefined);
    await temporaryInput?.cleanup().catch(() => undefined);
  }
}

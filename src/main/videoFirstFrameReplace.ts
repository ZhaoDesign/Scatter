import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AttachmentInput, VideoFirstFrameReplaceRequest, VideoFirstFrameReplaceResult } from "../shared/types";
import { isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl, type TemporaryRemoteMedia } from "./remoteMedia";

const execFileAsync = promisify(execFile);

async function findMediaTool(name: "ffmpeg" | "ffprobe"): Promise<string> {
  const candidates = process.platform === "win32"
    ? [`${name}.exe`, name]
    : [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`, name];
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-version"], { timeout: 10_000, maxBuffer: 1024 * 1024 });
      return candidate;
    } catch {
      // Keep looking for an installed media tool.
    }
  }
  throw new Error(`未找到 ${name === "ffmpeg" ? "FFmpeg" : "FFprobe"}，请安装后重试。`);
}

async function resolveInput(projectRoot: string, filePath: string, name: string, missingMessage: string): Promise<{ path: string; temporary: TemporaryRemoteMedia | null }> {
  const remoteUrl = normalizeRemoteMediaUrl(filePath);
  if (remoteUrl) {
    const temporary = await downloadRemoteMediaToTemp(remoteUrl, name || "input-media");
    return { path: temporary.path, temporary };
  }
  if (/^https?:/i.test(filePath)) throw new Error("输入素材链接无效。");
  const assetsRoot = await realpath(path.join(projectRoot, ".scatter", "assets"));
  const resolvedPath = await realpath(path.resolve(filePath));
  const relative = path.relative(assetsRoot, resolvedPath);
  if ((!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    && !isAllowedLinkedMediaPath(filePath)) {
    throw new Error("输入素材必须位于当前 Scatter 项目的素材目录中。");
  }
  const fileStats = await stat(resolvedPath);
  if (!fileStats.isFile()) throw new Error(missingMessage);
  return { path: resolvedPath, temporary: null };
}

export async function replaceVideoFirstFrame(request: VideoFirstFrameReplaceRequest): Promise<VideoFirstFrameReplaceResult> {
  let temporaryImage: TemporaryRemoteMedia | null = null;
  let temporaryEndImage: TemporaryRemoteMedia | null = null;
  let temporaryVideo: TemporaryRemoteMedia | null = null;
  const outputPath = path.join(os.tmpdir(), `scatter-first-frame-replaced-${randomUUID()}.mp4`);
  try {
    const projectRoot = path.resolve(request.projectPath);
    const image = await resolveInput(projectRoot, request.imagePath, request.imageName || "reference.png", "输入图片不是有效文件。");
    temporaryImage = image.temporary;
    const endImage = request.replaceEndFrame
      ? await resolveInput(projectRoot, request.endImagePath || "", request.endImageName || "last-frame.png", "尾帧替换图片不是有效文件。")
      : null;
    temporaryEndImage = endImage?.temporary || null;
    if (request.replaceEndFrame && !endImage) throw new Error("开启尾帧替换时需要连接第二张图片。");
    const video = await resolveInput(projectRoot, request.videoPath, request.videoName || "source.mp4", "输入视频不是有效文件。");
    temporaryVideo = video.temporary;

    const ffmpeg = await findMediaTool("ffmpeg");
    const ffprobe = await findMediaTool("ffprobe");
    const probe = await execFileAsync(ffprobe, [
      "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_frames", "-show_entries",
      "stream=width,height,avg_frame_rate,r_frame_rate,nb_read_frames,duration:frame=best_effort_timestamp_time", "-of", "json", video.path
    ], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
    const parsed = JSON.parse(probe.stdout) as {
      streams?: Array<{ width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; nb_read_frames?: string; duration?: string }>;
      frames?: Array<{ best_effort_timestamp_time?: string }>;
    };
    const { width, height } = parsed.streams?.[0] || {};
    if (!width || !height || width < 1 || height < 1 || width > 8192 || height > 8192) {
      throw new Error("无法读取视频画面尺寸。");
    }

    const stream = parsed.streams?.[0];
    const rate = stream?.avg_frame_rate || stream?.r_frame_rate || "30/1";
    const [rateNumerator, rateDenominator] = rate.split("/").map(Number);
    const frameRate = Number.isFinite(rateNumerator) && Number.isFinite(rateDenominator) && rateDenominator > 0
      ? rateNumerator / rateDenominator
      : 30;
    const frameTimestamps = (parsed.frames || [])
      .map((frame) => Number(frame.best_effort_timestamp_time))
      .filter(Number.isFinite);
    const frameCount = Number(stream?.nb_read_frames) || frameTimestamps.length;
    const replaceAtSeconds = request.replaceAtSeconds ?? 0;
    if (!Number.isFinite(replaceAtSeconds) || replaceAtSeconds < 0) throw new Error("替换时间必须是大于或等于 0 的秒数。");
    const videoDuration = Number(stream?.duration);
    if (Number.isFinite(videoDuration) && videoDuration > 0 && replaceAtSeconds >= videoDuration) {
      throw new Error("替换时间超出视频时长。");
    }
    let frameIndex = Math.round(replaceAtSeconds * frameRate);
    if (frameTimestamps.length) {
      const targetTime = frameTimestamps[0] + replaceAtSeconds;
      frameIndex = frameTimestamps.reduce((closestIndex, timestamp, index) =>
        Math.abs(timestamp - targetTime) < Math.abs(frameTimestamps[closestIndex] - targetTime) ? index : closestIndex, 0);
    }
    if (Number.isFinite(frameCount) && frameCount > 0 && frameIndex >= frameCount) {
      throw new Error("替换时间超出视频时长。");
    }
    if (request.replaceEndFrame && (!Number.isFinite(frameCount) || frameCount < 1)) {
      throw new Error("无法读取视频帧数，不能替换尾帧。");
    }
    if (!Number.isFinite(frameCount) || frameCount < 1) throw new Error("无法读取视频帧数。");
    const filterParts = [
      `[1:v]scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1,format=rgba[replacement_first]`,
      "[0:v]setpts=PTS-STARTPTS[base]"
    ];
    if (endImage) {
      filterParts.push(
        `[2:v]scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1,format=rgba[replacement_last]`,
        `[base][replacement_first]overlay=0:0:eof_action=repeat:shortest=1:enable='eq(n\\,${frameIndex})'[firstout]`,
        `[firstout][replacement_last]overlay=0:0:eof_action=repeat:shortest=1:enable='eq(n\\,${frameCount - 1})',format=yuv420p[outv]`
      );
    } else {
      filterParts.push(
        `[base][replacement_first]overlay=0:0:eof_action=repeat:shortest=1:enable='eq(n\\,${frameIndex})',format=yuv420p[outv]`
      );
    }
    const ffmpegArgs = [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", video.path,
      "-loop", "1", "-framerate", "30", "-i", image.path,
      ...(endImage ? ["-loop", "1", "-framerate", "30", "-i", endImage.path] : []),
      "-filter_complex", filterParts.join(";"),
      // The replacement still is looped as an input. Always cap output to the
      // source video's decoded frame count so a filter graph cannot keep
      // encoding forever if an FFmpeg build handles overlay EOF differently.
      "-map", "[outv]", "-map", "0:a?", "-frames:v", String(frameCount),
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
      outputPath
    ];
    await execFileAsync(ffmpeg, ffmpegArgs, { timeout: 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
    const outputStats = await stat(outputPath);
    if (!outputStats.isFile() || outputStats.size === 0) throw new Error("视频首帧替换没有生成有效结果。");

    const videoBaseName = path.basename(request.videoName || video.path, path.extname(request.videoName || video.path));
    const inputs: AttachmentInput[] = [{
      name: `${videoBaseName}-frame-replaced.mp4`,
      mime: "video/mp4",
      source: "generated",
      path: outputPath
    }];
    const [attachment] = await saveAttachments(projectRoot, inputs);
    return { video: attachment };
  } catch (error) {
    if (error instanceof Error && error.message.trim()) throw error;
    throw new Error("替换视频首帧失败。");
  } finally {
    await Promise.all([
      rm(outputPath, { force: true }).catch(() => undefined),
      temporaryImage?.cleanup().catch(() => undefined),
      temporaryEndImage?.cleanup().catch(() => undefined),
      temporaryVideo?.cleanup().catch(() => undefined)
    ]);
  }
}

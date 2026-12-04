import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AudioExtractionRequest, AudioExtractionResult } from "../shared/types";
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
      // Continue until an installed FFmpeg binary is found.
    }
  }
  throw new Error(`未找到 ${name === "ffmpeg" ? "FFmpeg" : "FFprobe"}，请安装后重试。`);
}

export async function extractVideoAudio(request: AudioExtractionRequest): Promise<AudioExtractionResult> {
  let temporaryInput: TemporaryRemoteMedia | null = null;
  let outputPath = "";
  try {
    const projectRoot = path.resolve(request.projectPath);
    const remoteUrl = normalizeRemoteMediaUrl(request.inputPath);
    let inputPath: string;
    if (remoteUrl) {
      temporaryInput = await downloadRemoteMediaToTemp(remoteUrl, request.inputName || "input-video.mp4");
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

    const ffmpeg = await findMediaTool("ffmpeg");
    const ffprobe = await findMediaTool("ffprobe");
    const audioProbe = await execFileAsync(ffprobe, [
      "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", inputPath
    ], { timeout: 60_000, maxBuffer: 1024 * 1024 });
    if (!audioProbe.stdout.trim()) throw new Error("这个视频没有可提取的音轨。");

    let durationMs: number | undefined;
    try {
      const durationProbe = await execFileAsync(ffprobe, [
        "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", inputPath
      ], { timeout: 30_000, maxBuffer: 1024 * 1024 });
      const seconds = Number(durationProbe.stdout.trim());
      if (Number.isFinite(seconds) && seconds > 0) durationMs = Math.round(seconds * 1000);
    } catch {
      // Duration is supplementary; extraction can still succeed without it.
    }

    const outputName = `${path.basename(request.inputName || inputPath, path.extname(request.inputName || inputPath)) || "extracted-audio"}-audio.m4a`;
    outputPath = path.join(os.tmpdir(), `scatter-audio-${randomUUID()}.m4a`);
    await execFileAsync(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-y", "-i", inputPath,
      "-map", "0:a:0", "-vn", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outputPath
    ], { timeout: 30 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 });
    const outputStats = await stat(outputPath);
    if (!outputStats.isFile() || outputStats.size === 0) throw new Error("音频文件未能成功生成。");

    const [attachment] = await saveAttachments(projectRoot, [{
      name: outputName,
      mime: "audio/mp4",
      source: "generated",
      path: outputPath
    }]);
    if (!attachment) throw new Error("音频文件未能保存到项目。");
    if (durationMs) attachment.durationMs = durationMs;
    return { attachment, ...(durationMs ? { durationMs } : {}) };
  } catch (error) {
    if (error instanceof Error && error.message.trim()) throw error;
    throw new Error("提取视频音频失败。");
  } finally {
    if (outputPath) await rm(outputPath, { force: true }).catch(() => undefined);
    await temporaryInput?.cleanup().catch(() => undefined);
  }
}

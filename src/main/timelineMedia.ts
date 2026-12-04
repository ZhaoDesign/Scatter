import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  Attachment,
  TimelineClip,
  TimelineComposition,
  TimelineExportProgress,
  TimelineExportRequest,
  TimelineExportResult,
  TimelineMediaInfo,
  TimelineTrack
} from "../shared/types";
import { isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";

const execFileAsync = promisify(execFile);
const activeTimelineExports = new Map<string, ChildProcess>();

interface ProbeInfo {
  durationSeconds: number;
  fps: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
  videoCodec?: string;
}

interface PreparedAsset {
  attachment: Attachment;
  path: string;
  probe: ProbeInfo;
}

export async function getTimelineMediaInfo(projectPath: string, attachment: Attachment): Promise<TimelineMediaInfo> {
  const inputPath = await resolveLocalAttachment(projectPath, attachment);
  const fileStat = await stat(inputPath);
  const cacheId = attachment.id.replace(/[^a-zA-Z0-9._-]/g, "_") || createHash("sha256").update(inputPath).digest("hex").slice(0, 32);
  const sourceFingerprint = `${fileStat.size}:${fileStat.mtimeMs}`;
  const cacheDirectory = path.join(path.resolve(projectPath), ".scatter", "cache", "timeline", cacheId);
  const metadataPath = path.join(cacheDirectory, "media.json");
  const filmstripPath = path.join(cacheDirectory, "filmstrip.png");
  const waveformPath = path.join(cacheDirectory, "waveform.json");
  await mkdir(cacheDirectory, { recursive: true });

  const ffprobe = await findExecutable("ffprobe");
  const ffmpeg = await findExecutable("ffmpeg");
  const probe = await probeMedia(ffprobe, inputPath);
  const kind = attachment.kind === "audio" ? "audio" : "video";
  let cached: Partial<TimelineMediaInfo> & { sourceFingerprint?: string } = {};
  try {
    cached = JSON.parse(await readFile(metadataPath, "utf8")) as Partial<TimelineMediaInfo> & { sourceFingerprint?: string };
  } catch {
    // Regenerate metadata and previews below.
  }
  const cacheMatches = cached.sourceFingerprint === sourceFingerprint;
  if (!cacheMatches) cached = {};

  let cachedFilmstripExists = false;
  try { await stat(filmstripPath); cachedFilmstripExists = true; } catch { /* regenerate */ }
  if (kind === "video" && (!cachedFilmstripExists || !cacheMatches)) {
    const interval = probe.durationSeconds > 0 ? Math.max(0.5, probe.durationSeconds / 20) : 0.5;
    const columns = 5;
    const rows = 4;
    await execFileAsync(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-y", "-i", inputPath,
      "-vf", `fps=1/${interval.toFixed(5)},scale=96:160:force_original_aspect_ratio=increase,crop=96:160,tile=${columns}x${rows}`,
      "-frames:v", "1", "-update", "1", filmstripPath
    ], { timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
  }
  if (kind === "audio" && !cached.waveform) {
    const waveform = await readWaveform(ffmpeg, inputPath);
    await writeFile(waveformPath, JSON.stringify(waveform));
    cached.waveform = waveform;
  }

  const filmstripDataUrl = kind === "video"
    ? `data:image/png;base64,${(await readFile(filmstripPath)).toString("base64")}`
    : undefined;
  const result: TimelineMediaInfo = {
    attachmentId: attachment.id,
    kind,
    durationFrames: Math.max(1, Math.round(probe.durationSeconds * 30)),
    fps: probe.fps,
    width: probe.width,
    height: probe.height,
    hasAudio: probe.hasAudio,
    codec: probe.videoCodec,
    ...(filmstripDataUrl ? { filmstripDataUrl } : {}),
    ...(cached.waveform ? { waveform: cached.waveform } : {})
  };
  await writeFile(metadataPath, JSON.stringify({ ...result, sourceFingerprint, filmstripDataUrl: undefined }));
  return result;
}

export async function runTimelineExport(
  request: TimelineExportRequest,
  onProgress: (progress: TimelineExportProgress) => void
): Promise<TimelineExportResult> {
  const issues = validateComposition(request.composition);
  if (issues.length) throw new Error(issues[0]);
  const fps = Math.max(1, Math.min(120, Math.round(request.composition.fps)));
  const durationFrames = compositionDurationFrames(request.composition);
  if (!durationFrames) throw new Error("时间轴里还没有可导出的片段。");
  const attachmentById = new Map(request.attachments.map((attachment) => [attachment.id, attachment]));
  const referencedIds = new Set(request.composition.tracks.flatMap((track) => track.clips.map((clip) => clip.attachmentId).filter((id): id is string => Boolean(id))));
  const assets = new Map<string, PreparedAsset>();
  for (const id of referencedIds) {
    const attachment = attachmentById.get(id);
    if (!attachment) throw new Error(`时间轴素材已丢失：${id}`);
    const inputPath = await resolveLocalAttachment(request.projectPath, attachment);
    assets.set(id, { attachment, path: inputPath, probe: await probeMedia(await findExecutable("ffprobe"), inputPath) });
  }

  const ffmpeg = await findExecutable("ffmpeg");
  const prepared = prepareFilterGraph(request.composition, assets, request.resolution, durationFrames);
  const requestId = request.requestId || randomUUID();
  const outputPath = path.join(os.tmpdir(), `scatter-timeline-${requestId}.mp4`);
  const args = ["-hide_banner", "-y", "-loglevel", "error", "-nostats", "-progress", "pipe:1"];
  for (const inputPath of prepared.inputs) args.push("-i", inputPath);
  args.push("-filter_complex", prepared.filterGraph, "-map", "[vout]");
  if (prepared.hasAudio) args.push("-map", "[aout]");
  args.push(
    "-t", (durationFrames / fps).toFixed(6), "-r", String(fps),
    "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
    ...(prepared.hasAudio ? ["-c:a", "aac", "-b:a", "192k"] : ["-an"]),
    "-movflags", "+faststart", outputPath
  );

  onProgress({ requestId, progress: 0, status: "preparing" });
  const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
  activeTimelineExports.set(requestId, child);
  let progressBuffer = "";
  let stderr = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    progressBuffer += chunk;
    const lines = progressBuffer.split(/\r?\n/);
    progressBuffer = lines.pop() || "";
    for (const line of lines) {
      const [key, raw] = line.split("=", 2);
      if (key !== "out_time_ms") continue;
      const seconds = Number(raw) / 1_000_000;
      const progress = Math.min(99, Math.round(seconds / (durationFrames / fps) * 100));
      onProgress({ requestId, progress, status: "exporting" });
    }
  });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => { stderr = `${stderr}${chunk}`.slice(-12_000); });

  try {
    const exitCode = await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code) => resolve(code ?? 1));
    });
    if (exitCode !== 0) {
      if (child.killed) throw new Error("导出已取消。");
      throw new Error(stderr.trim() || `FFmpeg 导出失败（退出码 ${exitCode}）。`);
    }
    const fileStat = await stat(outputPath);
    if (!fileStat.isFile() || fileStat.size === 0) throw new Error("FFmpeg 没有生成有效的视频文件。");
    const safeName = path.basename(request.fileName.trim() || "scatter-composition").replace(/\.mp4$/i, "") || "scatter-composition";
    const [attachment] = await saveAttachments(request.projectPath, [{
      name: `${safeName}.mp4`,
      mime: "video/mp4",
      source: "generated",
      path: outputPath
    }]);
    if (!attachment) throw new Error("导出文件保存到 Scatter 项目失败。");
    onProgress({ requestId, progress: 100, status: "completed" });
    return { attachment, durationFrames };
  } catch (error) {
    const message = error instanceof Error ? error.message : "导出失败。";
    const cancelled = message.includes("取消") || child.killed;
    onProgress({ requestId, progress: 0, status: cancelled ? "cancelled" : "error", message });
    throw error;
  } finally {
    activeTimelineExports.delete(requestId);
    await rm(outputPath, { force: true }).catch(() => undefined);
  }
}

export function cancelTimelineExport(requestId: string): void {
  activeTimelineExports.get(requestId)?.kill("SIGTERM");
}

export function prepareFilterGraph(
  composition: TimelineComposition,
  assets: Map<string, PreparedAsset>,
  resolution: TimelineExportRequest["resolution"],
  durationFrames = compositionDurationFrames(composition)
): { inputs: string[]; filterGraph: string; hasAudio: boolean } {
  const fps = Math.max(1, Math.min(120, Math.round(composition.fps)));
  const seconds = (frames: number): string => (frames / fps).toFixed(6);
  const videoTracks = composition.tracks.filter((track) => track.kind === "video" && !track.hidden);
  const firstVideo = videoTracks.flatMap((track) => track.clips).find((clip) => clip.attachmentId);
  const firstAsset = firstVideo?.attachmentId ? assets.get(firstVideo.attachmentId) : undefined;
  const baseWidth = composition.width || firstAsset?.probe.width || 1280;
  const baseHeight = composition.height || firstAsset?.probe.height || 720;
  const aspect = baseWidth / Math.max(baseHeight, 1);
  const outputWidth = resolution === "source" ? baseWidth : resolution === "720p"
    ? (aspect >= 1 ? 1280 : 720)
    : (aspect >= 1 ? 1920 : 1080);
  const outputHeight = resolution === "source" ? baseHeight : resolution === "720p"
    ? (aspect >= 1 ? 720 : 1280)
    : (aspect >= 1 ? 1080 : 1920);
  const inputs: string[] = [];
  const graph: string[] = [`color=c=black:s=${outputWidth}x${outputHeight}:r=${fps}:d=${seconds(durationFrames)},format=rgba[vbase]`];
  const clipInputIndex = new Map<string, number>();
  for (const track of composition.tracks) {
    for (const clip of track.clips) {
      if (!clip.attachmentId) continue;
      const asset = assets.get(clip.attachmentId);
      if (!asset) continue;
      const index = inputs.length;
      inputs.push(asset.path);
      clipInputIndex.set(clip.id, index);
    }
  }

  let currentVideoLabel = "vbase";
  let overlayCount = 0;
  for (let trackIndex = videoTracks.length - 1; trackIndex >= 0; trackIndex -= 1) {
    const track = videoTracks[trackIndex];
    for (const clip of [...track.clips].sort((a, b) => a.startFrame - b.startFrame)) {
      if (!clip.attachmentId) continue;
      const inputIndex = clipInputIndex.get(clip.id);
      const asset = assets.get(clip.attachmentId);
      if (inputIndex === undefined || !asset) continue;
      const speed = clip.speed || 1;
      const sourceDuration = clip.durationFrames * speed;
      const label = `vclip${overlayCount}`;
      const next = `vcomp${overlayCount}`;
      const dissolveInFrames = (composition.transitions || []).find((item) => item.toClipId === clip.id)?.durationFrames || 0;
      const fadeInFrames = Math.min(clip.durationFrames, Math.max(0, clip.fadeInFrames || 0, dissolveInFrames));
      const fadeOutFrames = Math.min(clip.durationFrames, Math.max(0, clip.fadeOutFrames || 0));
      const fadeIn = fadeInFrames / fps;
      const fadeOut = fadeOutFrames / fps;
      const fadeFilters = [
        ...(fadeIn > 0 ? [`fade=t=in:st=0:d=${fadeIn.toFixed(4)}:alpha=1`] : []),
        ...(fadeOut > 0 ? [`fade=t=out:st=${Math.max(0, clip.durationFrames / fps - fadeOut).toFixed(4)}:d=${fadeOut.toFixed(4)}:alpha=1`] : [])
      ].join(",");
      graph.push(`[${inputIndex}:v:0]trim=start=${seconds(clip.inFrame)}:duration=${seconds(sourceDuration)},setpts=(PTS-STARTPTS)/${speed},fps=${fps},scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=decrease,pad=${outputWidth}:${outputHeight}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=rgba${fadeFilters ? `,${fadeFilters}` : ""},setpts=PTS-STARTPTS+${seconds(clip.startFrame)}/TB[${label}]`);
      graph.push(`[${currentVideoLabel}][${label}]overlay=x=0:y=0:eof_action=pass:shortest=0:enable='between(t,${seconds(clip.startFrame)},${seconds(clip.startFrame + clip.durationFrames)})'[${next}]`);
      currentVideoLabel = next;
      overlayCount += 1;
    }
  }

  let textCount = 0;
  for (const track of composition.tracks.filter((item) => item.kind === "text" && !item.hidden)) {
    for (const clip of track.clips) {
      if (!clip.text?.trim()) continue;
      const text = escapeDrawtext(clip.text);
      const style = clip.style || { fontSize: 48, color: "white", position: "bottom" as const };
      const y = style.position === "top" ? "40" : style.position === "center" ? "(h-text_h)/2" : "h-text_h-64";
      const next = `vtext${textCount}`;
      graph.push(`[${currentVideoLabel}]drawtext=text='${text}':fontcolor=${escapeFilterValue(style.color)}:fontsize=${Math.max(8, Math.min(256, Math.round(style.fontSize)))}:x=(w-text_w)/2:y=${y}:enable='between(t,${seconds(clip.startFrame)},${seconds(clip.startFrame + clip.durationFrames)})'[${next}]`);
      currentVideoLabel = next;
      textCount += 1;
    }
  }
  graph.push(`[${currentVideoLabel}]format=yuv420p[vout]`);

  const audioLabels: string[] = [];
  let audioCount = 0;
  for (const track of composition.tracks) {
    if (track.kind === "audio" && track.muted) continue;
    if (track.kind !== "audio" && track.kind !== "video") continue;
    for (const clip of track.clips) {
      if (!clip.attachmentId || track.hidden && track.kind === "video") continue;
      const asset = assets.get(clip.attachmentId);
      const inputIndex = clipInputIndex.get(clip.id);
      if (!asset?.probe.hasAudio || inputIndex === undefined || track.kind === "video" && track.muted) continue;
      const label = `aclip${audioCount}`;
      const speed = clip.speed || 1;
      const sourceDuration = clip.durationFrames * speed;
      const startMs = Math.round(clip.startFrame / fps * 1000);
      const volume = Math.min(1, Math.max(0, clip.volume ?? 1));
      const dissolveInFrames = (composition.transitions || []).find((item) => item.toClipId === clip.id)?.durationFrames || 0;
      const dissolveOutFrames = (composition.transitions || []).find((item) => item.fromClipId === clip.id)?.durationFrames || 0;
      const fadeInFrames = Math.min(clip.durationFrames, Math.max(0, clip.fadeInFrames || 0, dissolveInFrames));
      const fadeOutFrames = Math.min(clip.durationFrames, Math.max(0, clip.fadeOutFrames || 0, dissolveOutFrames));
      const fadeIn = fadeInFrames / fps;
      const fadeOut = fadeOutFrames / fps;
      const filters = [
        `atrim=start=${seconds(clip.inFrame)}:duration=${seconds(sourceDuration)}`,
        "asetpts=PTS-STARTPTS",
        ...(speed !== 1 ? [`atempo=${speed}`] : []),
        `volume=${volume}`,
        ...(fadeIn > 0 ? [`afade=t=in:st=0:d=${fadeIn.toFixed(4)}`] : []),
        ...(fadeOut > 0 ? [`afade=t=out:st=${Math.max(0, clip.durationFrames / fps - fadeOut).toFixed(4)}:d=${fadeOut.toFixed(4)}`] : []),
        `adelay=${startMs}|${startMs}`
      ];
      graph.push(`[${inputIndex}:a:0]${filters.join(",")}[${label}]`);
      audioLabels.push(`[${label}]`);
      audioCount += 1;
    }
  }
  const hasAudio = audioLabels.length > 0;
  if (hasAudio) graph.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=longest:dropout_transition=0,alimiter=limit=0.95[aout]`);
  return { inputs, filterGraph: graph.join(";"), hasAudio };
}

async function resolveLocalAttachment(projectPath: string, attachment: Attachment): Promise<string> {
  if (attachment.remoteUrl || /^https?:/i.test(attachment.storedPath)) throw new Error(`“${attachment.originalName}”尚未保存到本地，先下载到 Scatter 再加入合成。`);
  const projectRoot = await realpath(path.resolve(projectPath));
  const inputPath = await realpath(path.resolve(attachment.storedPath));
  const assetsRoot = await realpath(path.join(projectRoot, ".scatter", "assets"));
  const relative = path.relative(assetsRoot, inputPath);
  const inProjectAssets = Boolean(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  if (!inProjectAssets && !(attachment.externalPath && isAllowedLinkedMediaPath(inputPath))) {
    throw new Error(`“${attachment.originalName}”不属于当前 Scatter 项目可读取的本地素材。`);
  }
  const fileStat = await stat(inputPath);
  if (!fileStat.isFile()) throw new Error(`素材文件不存在：${attachment.originalName}`);
  return inputPath;
}

async function probeMedia(ffprobe: string, inputPath: string): Promise<ProbeInfo> {
  const { stdout } = await execFileAsync(ffprobe, [
    "-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate",
    "-of", "json", inputPath
  ], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
  const value = JSON.parse(stdout) as { format?: { duration?: string }; streams?: Array<Record<string, unknown>> };
  const video = value.streams?.find((stream) => stream.codec_type === "video");
  const audio = value.streams?.some((stream) => stream.codec_type === "audio") || false;
  const fps = parseRate(String(video?.avg_frame_rate || video?.r_frame_rate || "30/1"));
  return {
    durationSeconds: Math.max(0, Number(value.format?.duration) || 0),
    fps,
    width: Number(video?.width) || undefined,
    height: Number(video?.height) || undefined,
    hasAudio: audio,
    videoCodec: typeof video?.codec_name === "string" ? video.codec_name : undefined
  };
}

function parseRate(value: string): number {
  const [numerator, denominator] = value.split("/").map(Number);
  if (!numerator || !denominator) return 30;
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0 ? rate : 30;
}

async function readWaveform(ffmpeg: string, inputPath: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", inputPath, "-vn", "-ac", "1", "-ar", "100", "-f", "f32le", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => { stderr = `${stderr}${chunk}`.slice(-4000); });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || "读取音频波形失败。"));
      const pcm = Buffer.concat(chunks);
      const samples = new Float32Array(Math.floor(pcm.length / 4));
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.abs(pcm.readFloatLE(i * 4));
      const peaks: number[] = [];
      const windowSize = 2;
      for (let i = 0; i < samples.length; i += windowSize) {
        peaks.push(Math.max(samples[i] || 0, samples[i + 1] || 0));
      }
      resolve(peaks);
    });
  });
}

async function findExecutable(name: "ffmpeg" | "ffprobe"): Promise<string> {
  const candidates = process.platform === "win32"
    ? [`${name}.exe`, name]
    : [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`, name];
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-version"], { timeout: 10_000, maxBuffer: 1024 * 1024 });
      return candidate;
    } catch {
      // Try the next common system installation path.
    }
  }
  throw new Error("找不到 FFmpeg/FFprobe，请安装 FFmpeg 后再使用多轨编辑器。");
}

function compositionDurationFrames(composition: TimelineComposition): number {
  return composition.tracks.reduce((maximum, track) => track.clips.reduce(
    (trackMaximum, clip) => Math.max(trackMaximum, clip.startFrame + clip.durationFrames), maximum
  ), 0);
}

function validateComposition(composition: TimelineComposition): string[] {
  if (!Number.isInteger(composition.fps) || composition.fps < 1 || composition.fps > 120) return ["帧率必须是 1–120 的整数。"];
  for (const track of composition.tracks) {
    const sorted = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);
    for (let index = 0; index < sorted.length; index += 1) {
      const clip = sorted[index];
      if (!Number.isInteger(clip.startFrame) || !Number.isInteger(clip.inFrame) || !Number.isInteger(clip.durationFrames) || clip.startFrame < 0 || clip.inFrame < 0 || clip.durationFrames < 1) {
        return [`${track.name} 上有无效片段时间。`];
      }
      if (index && sorted[index - 1].startFrame + sorted[index - 1].durationFrames > clip.startFrame) {
        const from = sorted[index - 1];
        const transition = (composition.transitions || []).find((item) => item.trackId === track.id && item.fromClipId === from.id && item.toClipId === clip.id);
        const overlapFrames = from.startFrame + from.durationFrames - clip.startFrame;
        if (!transition || transition.durationFrames !== overlapFrames) return [`${track.name} 上的片段不能重叠。`];
      }
      if (track.kind !== "text" && !clip.attachmentId) return [`${track.name} 上有未关联素材的片段。`];
      if (track.kind === "text" && clip.attachmentId) return [`${track.name} 文字片段结构无效。`];
    }
  }
  for (const transition of composition.transitions || []) {
    const track = composition.tracks.find((item) => item.id === transition.trackId && item.kind === "video");
    const from = track?.clips.find((clip) => clip.id === transition.fromClipId);
    const to = track?.clips.find((clip) => clip.id === transition.toClipId);
    if (!track || !from || !to || to.startFrame + transition.durationFrames !== from.startFrame + from.durationFrames) {
      return ["时间轴里有无效的叠化设置。"];
    }
  }
  return [];
}

function escapeDrawtext(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%").replace(/\n/g, "\\n");
}

function escapeFilterValue(value: string): string {
  return value.replace(/[^#a-zA-Z0-9(),.]/g, "");
}

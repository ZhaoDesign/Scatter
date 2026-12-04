import { app, nativeImage } from "electron";
import { copyFile, lstat, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Attachment, AttachmentInput, EagleBridgeStatus, EagleFolder, EagleSaveRequest } from "../shared/types";
import { isAllowedLinkedMediaPath, saveAttachments } from "./projectStore";
import { downloadRemoteMediaToTemp, normalizeRemoteMediaUrl } from "./remoteMedia";

const pluginFolderName = "scatter-eagle-bridge";
const pluginId = "com.scatter.eagle-bridge";
const eagleApiBase = "http://127.0.0.1:41595/api/v2";
const execFileAsync = promisify(execFile);

interface EagleBridgeSession {
  port: number;
  token: string;
}

interface EagleSelectedItem {
  id: string;
  name: string;
  filePath: string;
  ext?: string;
  size?: number;
  tags?: string[];
  folders?: string[];
  folderNames?: string[];
  annotation?: string;
}

interface EagleBridgeResponse {
  bridgeVersion?: number;
  libraryName?: string;
  items?: EagleSelectedItem[];
  folders?: EagleFolder[];
  selectedCount?: number;
}

interface EagleApiEnvelope<T> {
  status?: string;
  data?: T;
  message?: string;
  error?: string;
}

async function requestEagleApi<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${eagleApiBase}${pathname}`, {
    ...init,
    headers,
    signal: init.signal || AbortSignal.timeout(8000)
  });
  const envelope = await response.json().catch(() => null) as EagleApiEnvelope<T> | null;
  if (!response.ok || envelope?.status !== "success") {
    const message = envelope?.message || envelope?.error;
    throw new Error(typeof message === "string" && message ? message : `Eagle API 请求失败（${response.status}）。`);
  }
  return envelope.data as T;
}

async function tryRequestEagleApi<T>(pathname: string): Promise<T | null> {
  try {
    return await requestEagleApi<T>(pathname);
  } catch {
    return null;
  }
}

function eaglePluginDirectory(): string {
  return path.join(app.getPath("appData"), "Eagle", "Plugins", pluginFolderName);
}

function pluginManifest(): string {
  return JSON.stringify({
    id: pluginId,
    version: "1.2.0",
    platform: "mac",
    arch: "all",
    name: "Scatter 素材连接",
    logo: "logo.png",
    keywords: ["Scatter", "素材导入"],
    main: {
      runAfterInstall: true,
      serviceMode: true,
      frame: false,
      url: "index.html",
      width: 1,
      minWidth: 1,
      height: 1,
      minHeight: 1,
      maxWidth: 1,
      maxHeight: 1,
      resizable: false,
      opacity: 0
    }
  }, null, 2);
}

const eagleBridgeHtml = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Scatter Eagle Bridge</title></head>
<body><script src="index.js"></script></body>
</html>`;

const eagleBridgeRuntime = String.raw`
(function () {
  const http = require("http");
  const fs = require("fs");
  const path = require("path");
  const crypto = require("crypto");

  async function start(plugin) {
    const pluginPath = plugin && plugin.path ? plugin.path : __dirname;
    const sessionPath = path.join(pluginPath, "bridge-session.json");
    const token = crypto.randomBytes(32).toString("hex");
    let server;

    async function libraryInfo() {
      try { return await eagle.library.info(); } catch (_) { return {}; }
    }

    async function selectedItems() {
      const items = await eagle.item.getSelected();
      const folders = await eagle.folder.getAll();
      const folderNames = new Map(folders.map(function (folder) { return [folder.id, folder.name]; }));
      return items.map(function (item) {
        const ids = Array.isArray(item.folders) ? item.folders : [];
        return {
          id: item.id,
          name: item.name,
          filePath: item.filePath,
          ext: item.ext,
          size: item.size,
          tags: Array.isArray(item.tags) ? item.tags : [],
          folders: ids,
          folderNames: ids.map(function (id) { return folderNames.get(id); }).filter(Boolean),
          annotation: item.annotation || ""
        };
      });
    }

    async function folderTree() {
      const folders = await eagle.folder.getAll();
      const records = new Map();
      function visit(folder, parentId) {
        if (!folder || typeof folder.id !== "string" || typeof folder.name !== "string") return;
        const parent = typeof folder.parent === "string" && folder.parent ? folder.parent : parentId;
        const previous = records.get(folder.id);
        if (!previous) records.set(folder.id, { id: folder.id, name: folder.name, parent: parent || "" });
        else if (!previous.parent && parent) previous.parent = parent;
        if (Array.isArray(folder.children)) folder.children.forEach(function (child) { visit(child, folder.id); });
      }
      folders.forEach(function (folder) { visit(folder, ""); });
      const children = new Map();
      records.forEach(function (folder) {
        const parentId = folder.parent;
        if (!children.has(parentId)) children.set(parentId, []);
        children.get(parentId).push(folder.id);
      });
      function build(folderId, ancestors) {
        if (ancestors.has(folderId)) return null;
        const folder = records.get(folderId);
        if (!folder) return null;
        const nextAncestors = new Set(ancestors);
        nextAncestors.add(folderId);
        const nested = (children.get(folderId) || []).map(function (childId) { return build(childId, nextAncestors); }).filter(Boolean);
        return { id: folder.id, name: folder.name, ...(folder.parent ? { parent: folder.parent } : {}), children: nested };
      }
      return (children.get("") || []).map(function (folderId) { return build(folderId, new Set()); }).filter(Boolean);
    }

    server = http.createServer(async function (request, response) {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      const allowedPaths = request.method === "GET" ? ["/health", "/selected", "/folders"] : request.method === "POST" ? ["/save", "/folder-create"] : [];
      if (!allowedPaths.includes(url.pathname)) {
        response.writeHead(404).end(JSON.stringify({ error: "not-found" }));
        return;
      }
      if (request.headers["x-scatter-token"] !== token) {
        response.writeHead(401).end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      try {
        if (request.method === "POST" && (url.pathname === "/save" || url.pathname === "/folder-create")) {
          let body = "";
          for await (const chunk of request) {
            body += String(chunk);
            if (body.length > 32_768) throw new Error("request-too-large");
          }
          const payload = JSON.parse(body);
          if (url.pathname === "/folder-create") {
            const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 100) : "";
            const parentId = typeof payload.parentId === "string" ? payload.parentId : "";
            if (!name) {
              response.writeHead(400).end(JSON.stringify({ error: "folder-name-required" }));
              return;
            }
            const folder = await eagle.folder.create({ name: name, ...(parentId ? { parent: parentId } : {}) });
            response.writeHead(200).end(JSON.stringify({ folder: { id: folder.id, name: folder.name, ...(folder.parent ? { parent: folder.parent } : {}) } }));
            return;
          }
          const items = Array.isArray(payload.items) ? payload.items : [];
          const ids = [];
          for (const item of items) {
            if (typeof item.path !== "string" || !path.isAbsolute(item.path)) continue;
            ids.push(await eagle.item.addFromPath(item.path, {
              name: typeof item.name === "string" ? item.name : path.basename(item.path),
              ...(typeof item.website === "string" ? { website: item.website } : {}),
              ...(Array.isArray(item.tags) ? { tags: item.tags.filter(function (tag) { return typeof tag === "string" && tag.trim(); }) } : {}),
              ...(Array.isArray(item.folders) ? { folders: item.folders.filter(function (id) { return typeof id === "string" && id; }) } : {}),
              ...(typeof item.annotation === "string" && item.annotation.trim() ? { annotation: item.annotation.trim() } : {})
            }));
          }
          response.writeHead(ids.length ? 200 : 422).end(JSON.stringify({ itemIds: ids }));
          return;
        }
        const library = await libraryInfo();
        const items = await selectedItems();
        const payload = {
          bridgeVersion: 3,
          libraryName: library.name || "Eagle",
          selectedCount: items.length
        };
        if (url.pathname === "/folders") {
          response.writeHead(200).end(JSON.stringify(Object.assign({}, payload, { folders: await folderTree() })));
          return;
        }
        response.writeHead(200).end(JSON.stringify(url.pathname === "/health" ? payload : Object.assign({}, payload, { items: items })));
      } catch (_) {
        response.writeHead(503).end(JSON.stringify({ error: "eagle-api-unavailable" }));
      }
    });

    server.listen(0, "127.0.0.1", function () {
      const address = server.address();
      if (!address || typeof address === "string") return;
      fs.writeFileSync(sessionPath, JSON.stringify({ port: address.port, token: token }), { mode: 0o600 });
    });
    server.on("error", function (error) {
      try { fs.writeFileSync(path.join(pluginPath, "bridge-error.txt"), String(error)); } catch (_) {}
    });
  }

  if (typeof eagle !== "undefined" && typeof eagle.onPluginCreate === "function") {
    eagle.onPluginCreate(start);
  }
})();
`;

async function readSession(): Promise<EagleBridgeSession | null> {
  const sessionPath = path.join(eaglePluginDirectory(), "bridge-session.json");
  try {
    const metadata = await lstat(sessionPath);
    if (!metadata.isFile() || metadata.isSymbolicLink()) return null;
    const parsed = JSON.parse(await readFile(sessionPath, "utf8")) as Partial<EagleBridgeSession>;
    if (!Number.isInteger(parsed.port) || Number(parsed.port) < 1 || Number(parsed.port) > 65535) return null;
    if (typeof parsed.token !== "string" || !/^[a-f0-9]{64}$/.test(parsed.token)) return null;
    return { port: Number(parsed.port), token: parsed.token };
  } catch {
    return null;
  }
}

async function requestBridge(pathname: "/health" | "/selected" | "/folders"): Promise<EagleBridgeResponse | null> {
  const session = await readSession();
  if (!session) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${session.port}${pathname}`, {
      headers: { "x-scatter-token": session.token },
      signal: AbortSignal.timeout(1600)
    });
    if (!response.ok) return null;
    return await response.json() as EagleBridgeResponse;
  } catch {
    return null;
  }
}

async function requestBridgeSave(items: Array<{ path: string; name: string; website?: string; tags?: string[]; folders?: string[]; annotation?: string }>): Promise<boolean> {
  const session = await readSession();
  if (!session) return false;
  try {
    const response = await fetch(`http://127.0.0.1:${session.port}/save`, {
      method: "POST",
      headers: { "x-scatter-token": session.token, "content-type": "application/json" },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(60_000)
    });
    if (!response.ok) return false;
    const result = await response.json();
    return Array.isArray(result.itemIds) && result.itemIds.length === items.length;
  } catch {
    return false;
  }
}

export async function saveMediaToEagle(request: EagleSaveRequest): Promise<boolean> {
  const status = await getEagleBridgeStatus();
  if (!status.apiConnected && !status.connected) throw new Error("Eagle 尚未连接。请先打开 Eagle，再重试保存。");
  if (request.folderId) {
    const folders = await getEagleFolders();
    const containsFolder = (items: EagleFolder[]): boolean => items.some((folder) => folder.id === request.folderId || containsFolder(folder.children || []));
    if (!containsFolder(folders)) throw new Error("所选 Eagle 文件夹已不存在，请重新选择。");
  }
  let temporary: Awaited<ReturnType<typeof downloadRemoteMediaToTemp>> | null = null;
  try {
    let sourcePath = "";
    if (request.remoteUrl) {
      const remoteUrl = normalizeRemoteMediaUrl(request.remoteUrl);
      if (!remoteUrl) throw new Error("媒体链接无效，无法保存到 Eagle。");
      temporary = await downloadRemoteMediaToTemp(remoteUrl, request.originalName || "media");
      sourcePath = temporary.path;
    } else if (request.storedPath && isAllowedLinkedMediaPath(request.storedPath)) {
      sourcePath = await realpath(request.storedPath);
    } else if (request.storedPath && path.isAbsolute(request.projectPath)) {
      const assetsRoot = await realpath(path.join(request.projectPath, ".scatter", "assets"));
      const candidate = await realpath(request.storedPath);
      const relative = path.relative(assetsRoot, candidate);
      if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error("只能保存 Scatter 项目中的媒体到 Eagle。");
      }
      const metadata = await lstat(candidate);
      if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error("媒体文件不可用。");
      sourcePath = candidate;
    } else {
      throw new Error("媒体文件不可用。");
    }
    const tags = [...new Set((request.tags || []).map((tag) => tag.trim()).filter(Boolean))];
    const item = {
      path: sourcePath,
      name: request.originalName || path.basename(sourcePath),
      ...(request.remoteUrl ? { website: request.remoteUrl } : {}),
      ...(tags.length ? { tags } : {}),
      ...(request.folderId ? { folders: [request.folderId] } : {}),
      ...(request.annotation?.trim() ? { annotation: request.annotation.trim() } : {})
    };
    if (status.apiConnected) {
      const result = await requestEagleApi<{ id?: string }>("/item/add", {
        method: "POST",
        body: JSON.stringify(item),
        signal: AbortSignal.timeout(120_000)
      });
      if (!result?.id) throw new Error("Eagle 没有返回已保存素材的 ID。");
    } else {
      const saved = await requestBridgeSave([item]);
      if (!saved) throw new Error("Eagle 没有确认保存结果，请检查插件连接后重试。");
    }
    return true;
  } finally {
    await temporary?.cleanup().catch(() => undefined);
  }
}

export async function getEagleBridgeStatus(): Promise<EagleBridgeStatus> {
  const installed = existsSync(path.join(eaglePluginDirectory(), "manifest.json"));
  const [apiInfo, result] = await Promise.all([
    tryRequestEagleApi<{ version?: string }>("/app/info"),
    installed ? requestBridge("/health") : Promise.resolve(null)
  ]);
  const connected = result?.bridgeVersion === 3;
  return {
    installed,
    connected,
    apiConnected: Boolean(apiInfo),
    restartRequired: installed && !connected,
    selectedCount: connected ? result.selectedCount ?? 0 : 0,
    ...(result?.libraryName ? { libraryName: result.libraryName } : {})
  };
}

export async function getEagleFolders(): Promise<EagleFolder[]> {
  const apiResult = await tryRequestEagleApi<{ data?: EagleFolder[] } | EagleFolder[]>("/folder/get?offset=0&limit=1000");
  if (Array.isArray(apiResult)) return apiResult;
  if (apiResult && Array.isArray(apiResult.data)) return apiResult.data;
  const result = await requestBridge("/folders");
  if (!result || result.bridgeVersion !== 3 || !Array.isArray(result.folders)) {
    throw new Error("Eagle 素材连接需要更新。请在 Eagle 中重启 Scatter 素材连接插件后重试。");
  }
  return result.folders;
}

export async function createEagleFolder(name: string, parentId?: string): Promise<EagleFolder> {
  const folderName = name.trim();
  if (!folderName || folderName.length > 100) throw new Error("文件夹名称需要为 1 到 100 个字符。");
  const folders = await getEagleFolders();
  const folderExists = (items: EagleFolder[]): boolean => items.some((folder) => folder.id === parentId || folderExists(folder.children || []));
  if (parentId && !folderExists(folders)) throw new Error("所选 Eagle 文件夹已不存在，请刷新后重试。");
  const status = await getEagleBridgeStatus();
  if (status.apiConnected) {
    const folder = await requestEagleApi<EagleFolder>("/folder/create", {
      method: "POST",
      body: JSON.stringify({ name: folderName, ...(parentId ? { parent: parentId } : {}) })
    });
    if (!folder?.id) throw new Error("Eagle 没有返回新文件夹信息。");
    return folder;
  }
  const session = await readSession();
  if (!session) throw new Error("Eagle 连接尚未就绪。请启用 Scatter 素材连接插件后重试。");
  const response = await fetch(`http://127.0.0.1:${session.port}/folder-create`, {
    method: "POST",
    headers: { "x-scatter-token": session.token, "content-type": "application/json" },
    body: JSON.stringify({ name: folderName, ...(parentId ? { parentId } : {}) }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error("在 Eagle 中创建文件夹失败。");
  const result = await response.json() as { folder?: EagleFolder };
  if (!result.folder?.id) throw new Error("Eagle 没有返回新文件夹信息。");
  return result.folder;
}

export async function openEagleSelection(): Promise<EagleBridgeStatus> {
  if (process.platform !== "darwin") throw new Error("Eagle selection is currently supported on macOS.");
  const directory = eaglePluginDirectory();
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "manifest.json"), pluginManifest(), "utf8");
  await writeFile(path.join(directory, "index.html"), eagleBridgeHtml, "utf8");
  await writeFile(path.join(directory, "index.js"), eagleBridgeRuntime, "utf8");
  const logoCandidates = [
    path.join(app.getAppPath(), "resources", "app-icon.png"),
    path.join(process.resourcesPath, "app-icon.png")
  ];
  const logoSource = logoCandidates.find(existsSync);
  if (logoSource) {
    await copyFile(logoSource, path.join(directory, "logo.png"));
  } else {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="28" fill="#242424"/><path d="M32 92V36h64v14H48v8h42v13H48v8h48v13z" fill="#fff"/></svg>';
    await writeFile(path.join(directory, "logo.png"), nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`).resize({ width: 128, height: 128 }).toPNG());
  }
  const { stdout: _stdout } = await execFileAsync("open", ["-a", "Eagle"], { maxBuffer: 1024 * 1024 });
  void _stdout;
  return getEagleBridgeStatus();
}

function mimeFromPath(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".gif": return "image/gif";
    case ".avif": return "image/avif";
    case ".bmp": return "image/bmp";
    case ".svg": return "image/svg+xml";
    case ".tif":
    case ".tiff": return "image/tiff";
    case ".heic": return "image/heic";
    case ".heif": return "image/heif";
    case ".mp4": return "video/mp4";
    case ".mov": return "video/quicktime";
    case ".m4v": return "video/x-m4v";
    case ".webm": return "video/webm";
    case ".mkv": return "video/x-matroska";
    case ".avi": return "video/x-msvideo";
    default: return "application/octet-stream";
  }
}

export async function importEagleSelectedAssets(projectPath: string): Promise<Attachment[]> {
  const result = await requestBridge("/selected");
  if (!result) throw new Error("Eagle 连接尚未就绪。请在 Eagle 插件菜单中启用“Scatter 素材连接”，或重启 Eagle 后重试。");
  const items = Array.isArray(result.items) ? result.items : [];
  if (items.length === 0) throw new Error("Eagle 中还没有选中素材。请先在 Eagle 画面选择图片或视频，再回来导入。");

  const inputs: AttachmentInput[] = [];
  for (const item of items) {
    if (typeof item.filePath !== "string" || !path.isAbsolute(item.filePath)) continue;
    const mime = mimeFromPath(item.filePath);
    if (!mime.startsWith("image/") && !mime.startsWith("video/")) continue;
    try {
      const metadata = await lstat(item.filePath);
      if (!metadata.isFile() || metadata.isSymbolicLink()) continue;
      const fileMetadata = await stat(item.filePath);
      if (fileMetadata.size <= 0) continue;
      inputs.push({
        name: item.name || path.basename(item.filePath),
        mime,
        source: "eagle",
        path: item.filePath,
        eagleItemId: item.id,
        eagleLibraryName: result.libraryName,
        eagleTags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === "string") : [],
        eagleFolderIds: Array.isArray(item.folders) ? item.folders.filter((id): id is string => typeof id === "string") : [],
        eagleFolderNames: Array.isArray(item.folderNames) ? item.folderNames.filter((name): name is string => typeof name === "string") : [],
        eagleAnnotation: typeof item.annotation === "string" ? item.annotation : undefined
      });
    } catch {
      // Ignore Eagle entries that were moved or removed after selection.
    }
  }
  if (inputs.length === 0) throw new Error("Eagle 当前选中的素材无法读取，请重新选择后再试。");
  return saveAttachments(projectPath, inputs);
}

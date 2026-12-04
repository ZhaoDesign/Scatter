import { app } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  Attachment,
  CanvasGroupToolboxSummary,
  CanvasGroupToolboxTemplate,
  SaveCanvasGroupToolboxTemplateInput,
  ScatterNode
} from "../shared/types";
import { copyAttachmentsToProject, saveAttachments } from "./projectStore";
import { downloadRemoteMediaToTemp } from "./remoteMedia";

const fileName = "canvas-group-toolbox.json";
const assetProjectName = "canvas-group-toolbox-assets";
const maximumTemplates = 200;
let writeQueue: Promise<void> = Promise.resolve();

interface StoredTemplate extends CanvasGroupToolboxTemplate {}

function toolboxFilePath(): string {
  return path.join(app.getPath("userData"), fileName);
}

function toolboxAssetProjectPath(): string {
  return path.join(app.getPath("userData"), assetProjectName);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeTemplates(value: unknown): StoredTemplate[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is StoredTemplate => {
    if (!isRecord(item)) return false;
    return typeof item.id === "string" && typeof item.name === "string"
      && Array.isArray(item.nodes) && Array.isArray(item.edges) && Array.isArray(item.groups);
  }).slice(0, maximumTemplates);
}

async function readTemplates(): Promise<StoredTemplate[]> {
  const filePath = toolboxFilePath();
  if (!existsSync(filePath)) return [];
  try {
    return normalizeTemplates(JSON.parse(await readFile(filePath, "utf8")));
  } catch {
    return [];
  }
}

async function writeTemplates(templates: StoredTemplate[]): Promise<void> {
  const directory = app.getPath("userData");
  const target = toolboxFilePath();
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  const backup = `${target}.bak`;
  await mkdir(directory, { recursive: true });
  await writeFile(temporary, JSON.stringify(templates.slice(0, maximumTemplates), null, 2), "utf8");
  let movedPrevious = false;
  try {
    if (existsSync(target)) {
      await rm(backup, { force: true });
      await rename(target, backup);
      movedPrevious = true;
    }
    await rename(temporary, target);
  } catch (error) {
    if (movedPrevious && !existsSync(target)) await rename(backup, target).catch(() => undefined);
    throw error;
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

function serializeNode(node: ScatterNode): ScatterNode {
  const runtimeKey = /(?:Status|Error|Progress(?:Phase|Percent)?|JobId|TaskIds|TaskStatuses|RunCount|RunHistory|RunStartedAt|RunNumber|ResultIndex|OutputNodeId|ActiveRunId|QueuePosition|EstimatedWaitSeconds|CostCredits|ServiceStatus|RecoveryMode|RecoverySnapshot|RequestSnapshot|ResponseSnapshot|Artifacts|Records|LastRunAt|OutputText)$/i;
  const data = Object.fromEntries(Object.entries(node.data).filter(([key]) => !runtimeKey.test(key)));
  return { ...node, selected: false, data: data as ScatterNode["data"] };
}

function uniqueAttachments(nodes: ScatterNode[]): Attachment[] {
  const byId = new Map<string, Attachment>();
  for (const node of nodes) for (const attachment of node.data.attachments ?? []) byId.set(attachment.id, attachment);
  return [...byId.values()];
}

async function copyAttachmentsIntoToolbox(attachments: Attachment[]): Promise<Map<string, Attachment>> {
  await mkdir(toolboxAssetProjectPath(), { recursive: true });
  const copied = new Map<string, Attachment>();
  for (const attachment of attachments) {
    let inputPath = attachment.storedPath;
    let inputMime = attachment.mime;
    let cleanup: (() => Promise<void>) | undefined;
    if (attachment.remoteUrl) {
      const temporary = await downloadRemoteMediaToTemp(attachment.remoteUrl, attachment.originalName);
      inputPath = temporary.path;
      inputMime = temporary.mime || inputMime;
      cleanup = temporary.cleanup;
    }
    try {
      const [asset] = await saveAttachments(toolboxAssetProjectPath(), [{
        name: attachment.originalName,
        mime: inputMime,
        source: attachment.source,
        path: inputPath,
        eagleItemId: attachment.eagleItemId,
        eagleLibraryName: attachment.eagleLibraryName,
        eagleTags: attachment.eagleTags,
        eagleFolderIds: attachment.eagleFolderIds,
        eagleFolderNames: attachment.eagleFolderNames,
        eagleAnnotation: attachment.eagleAnnotation
      }]);
      copied.set(attachment.id, {
        ...asset,
        ...(attachment.durationMs ? { durationMs: attachment.durationMs } : {}),
        ...(attachment.remoteProvider ? { remoteProvider: attachment.remoteProvider } : {}),
        ...(attachment.remoteAssetId ? { remoteAssetId: attachment.remoteAssetId } : {})
      });
    } finally {
      await cleanup?.().catch(() => undefined);
    }
  }
  return copied;
}

function toSummary(template: StoredTemplate): CanvasGroupToolboxSummary {
  return {
    id: template.id,
    name: template.name,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
    nodeCount: template.nodeCount,
    groupCount: template.groupCount
  };
}

export async function listCanvasGroupToolbox(): Promise<CanvasGroupToolboxSummary[]> {
  return (await readTemplates()).map(toSummary);
}

export async function saveCanvasGroupToolboxTemplate(input: SaveCanvasGroupToolboxTemplateInput): Promise<CanvasGroupToolboxSummary[]> {
  return enqueueWrite(async () => {
    const templates = await readTemplates();
    const id = randomUUID();
    const now = new Date().toISOString();
    const nodes = input.nodes.map(serializeNode);
    const attachmentMap = await copyAttachmentsIntoToolbox(uniqueAttachments(nodes));
    const storedNodes = nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        attachments: (node.data.attachments ?? []).map((attachment) => attachmentMap.get(attachment.id) ?? attachment)
      }
    }));
    const template: StoredTemplate = {
      id,
      name: input.name.trim().slice(0, 80) || "未命名分组",
      createdAt: now,
      updatedAt: now,
      nodeCount: storedNodes.length,
      groupCount: input.groups.length,
      nodes: storedNodes,
      edges: input.edges.map((edge) => ({ ...edge, selected: false })),
      groups: input.groups.map((group) => ({ ...group, nodeIds: [...group.nodeIds], childGroupIds: [...group.childGroupIds] }))
    };
    await writeTemplates([template, ...templates].slice(0, maximumTemplates));
    return (await readTemplates()).map(toSummary);
  });
}

export async function renameCanvasGroupToolboxTemplate(id: string, name: string): Promise<CanvasGroupToolboxSummary[]> {
  return enqueueWrite(async () => {
    const templates = (await readTemplates()).map((template) => template.id === id
      ? { ...template, name: name.trim().slice(0, 80) || template.name, updatedAt: new Date().toISOString() }
      : template);
    await writeTemplates(templates);
    return templates.map(toSummary);
  });
}

export async function deleteCanvasGroupToolboxTemplate(id: string): Promise<CanvasGroupToolboxSummary[]> {
  return enqueueWrite(async () => {
    const templates = (await readTemplates()).filter((template) => template.id !== id);
    await writeTemplates(templates);
    return templates.map(toSummary);
  });
}

export async function loadCanvasGroupToolboxTemplate(projectPath: string, id: string): Promise<CanvasGroupToolboxTemplate | null> {
  const template = (await readTemplates()).find((item) => item.id === id);
  if (!template) return null;
  const attachments = uniqueAttachments(template.nodes);
  const copied = await copyAttachmentsToProject(projectPath, attachments);
  const attachmentMap = new Map(attachments.map((attachment, index) => [attachment.id, copied[index]]));
  return {
    ...template,
    nodes: template.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        attachments: (node.data.attachments ?? []).map((attachment) => attachmentMap.get(attachment.id) ?? attachment)
      }
    }))
  };
}

function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
  const current = writeQueue.then(operation, operation);
  writeQueue = current.then(() => undefined, () => undefined);
  return current;
}

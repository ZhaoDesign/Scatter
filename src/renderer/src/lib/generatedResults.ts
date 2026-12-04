import type { Attachment, GeneratedResultItem, ScatterNode } from "../../../shared/types";

export interface MediaRef {
  attachment: Attachment;
  nodeId: string;
  nodeTitle: string;
}

export function collectGeneratedResults(nodes: ScatterNode[]): GeneratedResultItem[] {
  const out: GeneratedResultItem[] = [];
  for (const node of nodes) {
    if (node.data.nodeKind !== "image-reference" && node.data.nodeKind !== "video-reference" && node.data.nodeKind !== "audio-reference" && node.data.nodeKind !== "media-reference") continue;
    for (const attachment of node.data.attachments) {
      if (attachment.source !== "generated") continue;
      if (attachment.kind !== "image" && attachment.kind !== "video" && attachment.kind !== "audio") continue;
      if (attachment.kind === "audio" && node.data.nodeKind !== "media-reference" && node.data.nodeKind !== "audio-reference") continue;
      const kind = attachment.kind;
      const isViggle = Boolean(node.data.viggleGenerationNodeId);
      out.push({
        id: `${node.id}:${attachment.id}`,
        kind,
        attachment,
        nodeId: node.id,
        nodeTitle: node.data.title,
        source: isViggle ? "viggle" : node.data.pixverseGenerationNodeId ? "pixverse" : "other",
        runNumber: node.data.viggleRunNumber ?? node.data.pixverseRunNumber,
        resultIndex: node.data.viggleResultIndex ?? node.data.pixverseResultIndex,
        createdAt: attachment.createdAt,
        generationNodeId: node.data.viggleGenerationNodeId ?? node.data.pixverseGenerationNodeId
      });
    }
  }
  return out;
}

export function collectAllMedia(nodes: ScatterNode[]): MediaRef[] {
  const out: MediaRef[] = [];
  for (const node of nodes) {
    if (node.data.nodeKind !== "image-reference" && node.data.nodeKind !== "video-reference" && node.data.nodeKind !== "audio-reference" && node.data.nodeKind !== "media-reference") continue;
    for (const attachment of node.data.attachments) {
      if (attachment.kind !== "image" && attachment.kind !== "video" && attachment.kind !== "audio") continue;
      out.push({ attachment, nodeId: node.id, nodeTitle: node.data.title });
    }
  }
  return out;
}

export function generationNodeConfig(node: ScatterNode | undefined): { kind: "viggle" | "pixverse" | null; viggle?: { enhanceMode: "normal" | "planner" | "agent"; prompt: string; watermark: boolean }; pixverse?: { mode: "image" | "video"; model: string; settings: Record<string, string | number | boolean> } } {
  if (!node) return { kind: null };
  if (node.data.nodeKind === "viggle-remake") {
    return { kind: "viggle", viggle: { enhanceMode: node.data.viggleEnhanceMode || "planner", prompt: node.data.vigglePrompt || "", watermark: Boolean(node.data.viggleWatermark) } };
  }
  if (node.data.nodeKind === "pixverse-generation") {
    return { kind: "pixverse", pixverse: { mode: node.data.pixverseMode === "image" ? "image" : "video", model: node.data.pixverseModel || "", settings: (node.data.pixverseSettings || {}) as Record<string, string | number | boolean> } };
  }
  return { kind: null };
}

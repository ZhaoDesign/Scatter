import type { Attachment, ScatterNodeData, RunMode } from "../../../shared/types";
import { mediaKindOfAttachment } from "../domain/referenceAssignments";

export type ConnectedNodeSide = "left" | "right";
export type MediaAccept = "image" | "video" | "audio" | "visual" | "any";

export interface NodeRuntimeActions {
  updateNodeData: (nodeId: string, patch: Partial<ScatterNodeData>) => void;
  updateReplicationScope?: (nodeId: string, patch: Partial<ScatterNodeData>) => void;
  beginNodeEdit: () => void;
  commitNodeEdit: () => void;
  chooseFilesForNode: (nodeId: string) => Promise<void>;
  chooseViggleMaterialsForNode: (nodeId: string) => Promise<void>;
  addViggleMaterialsForNode: (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste") => Promise<void>;
  openMediaPickerForNode?: (nodeId: string) => void;
  openTimelineEditor?: (nodeId: string) => void;
  openDirectorDesk?: (nodeId: string) => void;
  addFilesToNode: (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste", accept?: MediaAccept) => Promise<void>;
  replaceFilesForNode: (nodeId: string, files: FileList | File[], source: "upload" | "drop" | "paste", accept?: MediaAccept) => Promise<void>;
  removeAttachment: (nodeId: string, attachmentId: string) => void;
  setVideoAudioEnabled?: (nodeId: string, enabled: boolean) => Promise<void>;
  createConnectedNode: (nodeId: string, side: ConnectedNodeSide, targetHandleId?: string) => void;
  createVideoInputForFrameExtraction: (nodeId: string) => void;
  createVideoInputForVideoProcessing?: (nodeId: string) => void;
  createMediaInputForFirstFrameReplace?: (nodeId: string, mediaKind: "image" | "video") => void;
  duplicateNode: (nodeId: string) => void;
  copyNodeToClipboard?: (nodeId: string) => void;
  addNodeToAssets?: (nodeId: string, category?: "role" | "scene") => void;
  deleteNode: (nodeId: string) => void;
  runNode: (nodeId: string, mode: RunMode, promptOutputPath?: string) => Promise<boolean>;
  runPromptNode?: (nodeId: string) => Promise<void>;
  runModelCallNode?: (nodeId: string) => Promise<void>;
  runReplicationNode?: (nodeId: string) => Promise<void>;
  runDepthConversion?: (nodeId: string) => Promise<void>;
  runVideoFrameExtraction?: (nodeId: string) => Promise<void>;
  runAudioExtraction?: (nodeId: string) => Promise<void>;
  runVideoProcessing?: (nodeId: string) => Promise<void>;
  runVideoFirstFrameReplace?: (nodeId: string) => Promise<void>;
  runPixverseGeneration?: (nodeId: string) => Promise<void>;
  runViggleRemake?: (nodeId: string) => Promise<void>;
  runViggleImageGeneration?: (nodeId: string) => Promise<void>;
  stopViggleImageGeneration?: (nodeId: string) => void;
  runViggleSwapDemo?: (nodeId: string) => Promise<void>;
  runViggleSwapDemo2?: (nodeId: string) => Promise<void>;
  stopViggleSwapDemo?: (nodeId: string) => void;
  restoreAndRetryGeneration?: (resultNodeId: string) => Promise<void>;
  selectCanvasNode?: (nodeId: string) => void;
  navigateToCanvasNode?: (nodeId: string, returnNodeId: string) => void;
  openNodeDetail?: (nodeId: string) => void;
  openVigglePresets?: (nodeId: string) => void;
  /** Update the alias for a connected material within this task; syncs body tokens. */
  updateReferenceAlias: (nodeId: string, mediaNodeId: string, alias: string) => void;
  /** Update the purpose/usage note for a connected material within this task. */
  updateReferencePurpose: (nodeId: string, mediaNodeId: string, purpose: string) => void;
  /** Toggle a media node's task-local role: numbered reference vs analysis-only (no alias). */
  updateReferenceRole: (nodeId: string, mediaNodeId: string, analysisOnly: boolean) => void;
  /** Move a connected material up/down in this task's reference order. */
  moveReference: (nodeId: string, mediaNodeId: string, direction: -1 | 1) => void;
  /** Persist an explicitly ordered list of connected media references. */
  reorderReferences: (nodeId: string, mediaNodeIds: string[]) => void;
  /** Remove the edge connecting a material node into this task. */
  unlinkReference: (nodeId: string, mediaNodeId: string) => void;
}

export let taskNodeActions: NodeRuntimeActions | null = null;

export function setTaskNodeActions(actions: NodeRuntimeActions): void {
  taskNodeActions = actions;
}

export function mediaAcceptMime(accept: MediaAccept): string {
  if (accept === "image") return "image/*";
  if (accept === "video") return "video/*";
  if (accept === "audio") return "audio/*";
  if (accept === "visual") return "image/*,video/*";
  return "image/*,video/*,audio/*";
}

export function filterMediaFiles(files: FileList | File[], accept: MediaAccept): File[] {
  const list = Array.from(files);
  const isKind = (file: File, kind: Exclude<MediaAccept, "any">): boolean => file.type.startsWith(`${kind}/`) || (kind === "video" && /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name)) || (kind === "image" && /\.(png|jpe?g|webp|gif|avif|svg|bmp|tiff?)$/i.test(file.name)) || (kind === "audio" && /\.(aac|aiff?|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i.test(file.name));
  return list.filter((file) => accept === "any" ? isKind(file, "image") || isKind(file, "video") || isKind(file, "audio")
    : accept === "visual" ? isKind(file, "image") || isKind(file, "video")
      : isKind(file, accept));
}

export function firstMediaAttachment(data: ScatterNodeData, accept: MediaAccept): Attachment | null {
  return data.attachments.find((attachment) => {
    if (accept === "any") return true;
    const kind = mediaKindOfAttachment(attachment);
    return accept === "visual" ? kind === "image" || kind === "video" : kind === accept;
  }) || null;
}

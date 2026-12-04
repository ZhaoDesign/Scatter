import type { Attachment, AttachmentSource } from "../../../shared/types";

export type MediaKindFilter = "all" | "image" | "video" | "audio";
export type MediaSourceFilter = "all" | "generated" | "uploaded";
export type MediaTimeFilter = "all" | "7d" | "30d" | "90d" | "custom";
export type MediaSort = "newest" | "oldest";

export interface MediaFilterState {
  kind: MediaKindFilter;
  source: MediaSourceFilter;
  time: MediaTimeFilter;
  startDate: string;
  endDate: string;
  query: string;
  sort: MediaSort;
}

export const defaultMediaFilter: MediaFilterState = {
  kind: "all",
  source: "all",
  time: "all",
  startDate: "",
  endDate: "",
  query: "",
  sort: "newest"
};

const uploadedSources: AttachmentSource[] = ["upload", "drop", "paste", "clipboard"];

export function isUploadedSource(source: AttachmentSource): boolean {
  return uploadedSources.includes(source);
}

function timeMatches(createdAt: string, filter: MediaFilterState, nowMs = Date.now()): boolean {
  if (filter.time === "all") return true;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return true;
  if (filter.time === "custom") {
    if (filter.startDate) {
      const start = Date.parse(`${filter.startDate}T00:00:00`);
      if (!Number.isNaN(start) && created < start) return false;
    }
    if (filter.endDate) {
      const end = Date.parse(`${filter.endDate}T23:59:59.999`);
      if (!Number.isNaN(end) && created > end) return false;
    }
    return true;
  }
  const days = filter.time === "7d" ? 7 : filter.time === "30d" ? 30 : 90;
  return created >= nowMs - days * 24 * 60 * 60 * 1000;
}

export function filterAttachments<T extends { attachment: Attachment }>(
  items: T[],
  filter: MediaFilterState
): T[] {
  const query = filter.query.trim().toLowerCase();
  const out = items.filter((item) => {
    if (filter.kind !== "all" && item.attachment.kind !== filter.kind) return false;
    if (filter.source === "generated" && item.attachment.source !== "generated") return false;
    if (filter.source === "uploaded" && !isUploadedSource(item.attachment.source)) return false;
    if (query && !item.attachment.originalName.toLowerCase().includes(query)) return false;
    return timeMatches(item.attachment.createdAt, filter);
  });
  out.sort((a, b) => {
    const diff = Date.parse(a.attachment.createdAt) - Date.parse(b.attachment.createdAt);
    return filter.sort === "newest" ? -diff : diff;
  });
  return out;
}

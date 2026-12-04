import type { ReactElement } from "react";
import { useI18n } from "../lib/i18n";
import type { MediaFilterState, MediaKindFilter, MediaSourceFilter, MediaTimeFilter } from "../lib/mediaFilters";
import { Segmented, SegmentedItem } from "./ui/segmented";

interface MediaFilterBarProps {
  filter: MediaFilterState;
  onChange: (filter: MediaFilterState) => void;
  showKind?: boolean;
  showAudio?: boolean;
}

export function MediaFilterBar({ filter, onChange, showKind = true, showAudio = true }: MediaFilterBarProps): ReactElement {
  const { t } = useI18n();
  const set = (patch: Partial<MediaFilterState>): void => onChange({ ...filter, ...patch });
  return (
    <div className="media-filter-bar">
      {showKind ? (
        <Segmented aria-label={t("results.images")}>
          <SegmentedItem icon="tasks" selected={filter.kind === "all"} aria-label={t("mediaFilter.all")} onClick={() => set({ kind: "all" as MediaKindFilter })} />
          <SegmentedItem icon="image-square" selected={filter.kind === "image"} aria-label={t("results.images")} onClick={() => set({ kind: "image" as MediaKindFilter })} />
          <SegmentedItem icon="video" selected={filter.kind === "video"} aria-label={t("results.videos")} onClick={() => set({ kind: "video" as MediaKindFilter })} />
          {showAudio ? <SegmentedItem icon="voice-5-bars, soundwave.svg" selected={filter.kind === "audio"} aria-label={t("results.audios")} onClick={() => set({ kind: "audio" as MediaKindFilter })} /> : null}
        </Segmented>
      ) : null}
      <select className="media-filter-select" aria-label={t("mediaFilter.sourceAll")} value={filter.source} onChange={(e) => set({ source: e.currentTarget.value as MediaSourceFilter })}>
        <option value="all">{t("mediaFilter.sourceAll")}</option>
        <option value="generated">{t("mediaFilter.sourceGenerated")}</option>
        <option value="uploaded">{t("mediaFilter.sourceUploaded")}</option>
      </select>
      <select className="media-filter-select" aria-label={t("mediaFilter.timeAll")} value={filter.time} onChange={(e) => set({ time: e.currentTarget.value as MediaTimeFilter })}>
        <option value="all">{t("mediaFilter.timeAll")}</option>
        <option value="7d">{t("mediaFilter.time7d")}</option>
        <option value="30d">{t("mediaFilter.time30d")}</option>
        <option value="90d">{t("mediaFilter.time90d")}</option>
        <option value="custom">{t("mediaFilter.timeCustom")}</option>
      </select>
      {filter.time === "custom" ? (
        <>
          <input className="media-filter-date" type="date" aria-label={t("mediaFilter.timeFrom")} value={filter.startDate} onChange={(e) => set({ startDate: e.currentTarget.value })} />
          <input className="media-filter-date" type="date" aria-label={t("mediaFilter.timeTo")} value={filter.endDate} onChange={(e) => set({ endDate: e.currentTarget.value })} />
        </>
      ) : null}
      <input className="media-filter-search" type="search" aria-label={t("mediaFilter.searchPlaceholder")} placeholder={t("mediaFilter.searchPlaceholder")} value={filter.query} onChange={(e) => set({ query: e.currentTarget.value })} />
      <select className="media-filter-select" aria-label={t("mediaFilter.sortNewest")} value={filter.sort} onChange={(e) => set({ sort: e.currentTarget.value as MediaFilterState["sort"] })}>
        <option value="newest">{t("mediaFilter.sortNewest")}</option>
        <option value="oldest">{t("mediaFilter.sortOldest")}</option>
      </select>
    </div>
  );
}

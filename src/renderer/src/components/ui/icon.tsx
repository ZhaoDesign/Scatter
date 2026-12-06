import clsx from "clsx";
import type { CSSProperties, ReactElement } from "react";

const svgModules = import.meta.glob("../../assets/icons/**/*.svg", {
  eager: true,
  import: "default",
  query: "?raw"
}) as Record<string, string>;

const appIconAliases: Record<string, string> = {
  "chevron-down": "chevron-down-md",
  "external-link": "link-external",
  "file-down": "download",
  "file-text": "notepad",
  "image-icon": "image-square",
  inbox: "folder-stuffed",
  layers: "stack",
  "list-checks": "tasks",
  "panel-right-open": "sidebar-right-expand",
  save: "status"
};

function normalizeIconKey(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/\.svg$/i, "").toLowerCase();
}

function iconBaseName(value: string): string {
  const parts = value.split("/");
  return parts[parts.length - 1] || value;
}

function prepareSvg(svg: string): string {
  return svg
    .replace(/<svg\b/i, '<svg focusable="false" aria-hidden="true"')
    .replace(/(fill|stroke)="#7D7D7D"/gi, '$1="currentColor"');
}

function buildIconRegistry(): Record<string, string> {
  const registry: Record<string, string> = {};
  const aliasEntries: Array<[string, string]> = [];

  // Xiaoyunque-style toolbar icons: 1.5px linear strokes, currentColor.
  // These live here (not as SVG asset files) so the toolbar can use them
  // without adding new asset files; existing file-based icons are untouched.
  const inlineIconSvgs: Record<string, string> = {
    "xyq-plus":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
    "xyq-select":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3.5 3.5"/></svg>',
    "xyq-pan":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>',
    "xyq-fit":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5a1 1 0 0 1 1-1h4"/><path d="M15 4h4a1 1 0 0 1 1 1v4"/><path d="M20 15v4a1 1 0 0 1-1 1h-4"/><path d="M9 20H5a1 1 0 0 1-1-1v-4"/></svg>',
    "xyq-undo":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    "xyq-redo":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
    "xyq-chevron-down":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    "xyq-cube":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 4 9.5 2"/><path d="M12 3.5V1.5"/><path d="M13.5 4l1-2"/><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="M12 12 20 7.5"/><path d="M12 12 4 7.5"/><path d="M12 12v9"/></svg>',
    "xyq-book":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Z"/><path d="M12 6v14"/></svg>',
    "xyq-list":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9.5h8"/><path d="M8 14.5h5"/></svg>',
    "xyq-cursor":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3.5 19 11l-6.3 1.7L9.4 19 5 3.5Z"/></svg>',
    "xyq-image":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m4.5 17 4.5-4.5 3 3L16 11l3.5 3.5"/></svg>',
    "xyq-video":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10.5 5-3.5v10l-5-3.5"/></svg>',
    "xyq-audio":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10v4"/><path d="M9 7v10"/><path d="M13 9.5v5"/><path d="M17 6v12"/><path d="M21 9.5v5"/></svg>',
    "xyq-text":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h16v2"/><path d="M9 20h6"/><path d="M12 5v15"/></svg>',
    "xyq-at":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.93 7.94"/></svg>',
    "xyq-wand":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3l1.5 3.5L19 8l-3.5 1.5L14 13l-1.5-3.5L9 8l3.5-1.5L14 3Z"/><path d="M3 21l7-7"/><path d="M19 15l.8 1.7 1.7.8-1.7.8L19 20l-.8-1.7-1.7-.8 1.7-.8L19 15Z"/></svg>',
    "xyq-check":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5L19.5 7"/></svg>'
  };

  Object.entries(inlineIconSvgs).forEach(([name, rawSvg]) => {
    registry[normalizeIconKey(name)] = prepareSvg(rawSvg);
  });

  Object.entries(svgModules).forEach(([path, rawSvg]) => {
    const svg = prepareSvg(rawSvg);
    const relativePath = normalizeIconKey(path.replace(/^.*\/assets\/icons\//, ""));
    const baseName = iconBaseName(relativePath);

    registry[relativePath] = svg;
    registry[baseName] = svg;

    baseName.split(",").forEach((alias) => {
      aliasEntries.push([normalizeIconKey(alias), svg]);
    });
  });

  aliasEntries.forEach(([alias, svg]) => {
    if (alias && !registry[alias]) {
      registry[alias] = svg;
    }
  });

  return registry;
}

const iconRegistry = buildIconRegistry();

export const iconNames = Object.freeze(Object.keys(iconRegistry).sort());

export interface IconProps {
  name: string;
  size?: number | string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  "aria-label"?: string;
}

export function Icon({ name, size = 16, className, style, title, "aria-label": ariaLabel }: IconProps): ReactElement {
  const normalizedName = normalizeIconKey(name);
  const resolvedName = appIconAliases[normalizedName] || normalizedName;
  const svg = iconRegistry[normalizeIconKey(resolvedName)];
  const label = ariaLabel || title;
  const iconStyle: CSSProperties = {
    width: size,
    height: size,
    ...style
  };

  if (!svg) {
    return (
      <span
        className={clsx("app-icon", "app-icon-missing", className)}
        style={iconStyle}
        title={title}
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
      />
    );
  }

  return (
    <span
      className={clsx("app-icon", className)}
      style={iconStyle}
      title={title}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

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
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5L19.5 7"/></svg>',
    "xyq-hide-edges":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.2 0 8.7 4.1 9.5 6-.3.7-1 1.7-2 2.7"/><path d="M6.2 6.2C4.1 7.4 2.8 9.2 2.5 11c.5 1.1 1.5 2.2 2.9 3.1"/></svg>',
    "xyq-arrange":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M10 7h4v10"/><path d="m12 15 2 2 2-2"/></svg>',
    "xyq-role":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.5a3 3 0 0 1 0 5.8M17 14a4.5 4.5 0 0 1 3.5 4.4"/></svg>',
    "xyq-scene":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 3-4 5 6"/></svg>',
    "xyq-3d":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.7 7.5 4.5 7.5-4.5M12 12.2V21"/></svg>',
    "xyq-multitrack":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18M3 10h18M3 15h18M3 20h18"/><rect x="5" y="3" width="5" height="4" rx="1"/><rect x="12" y="8" width="7" height="4" rx="1"/><rect x="7" y="13" width="5" height="4" rx="1"/><rect x="14" y="18" width="4" height="4" rx="1"/></svg>',
    "xyq-role-scene":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="3"/><path d="M2.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15 6h6v12h-6zM16.5 14l1.5-2 1.5 2"/></svg>',
    "xyq-minimap":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M14 4v16M3 10h18M3 15h18"/><rect x="9" y="11" width="4" height="3" rx=".5"/></svg>',
    "xyq-snap-grid":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/><path d="m7 12 2 2 4-4"/></svg>',
    "xyq-touchpad":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 14h18M9 14v6"/><path d="M12 8v2m4-2v2"/></svg>',
    "xyq-mouse":
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v6m0 0-2-2m2 2 2-2"/></svg>'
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

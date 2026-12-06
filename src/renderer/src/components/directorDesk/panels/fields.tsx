import { useEffect, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import type { DirectorVector3 } from "../../../../../shared/types";

/**
 * 导演台面板共用的字段控件（panels/fields.tsx）。
 * 样式只复用现有 CSS 变量，不自造视觉系统；数字框用本地文本态 + 失焦/回车提交，
 * 避免受控 number 输入在输负号、输小数点中途被回滚。
 */

export const fieldLabelStyle: CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--color-text)",
  marginBottom: 4
};

export const inputStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "4px 6px",
  fontSize: 12,
  color: "var(--color-text)",
  background: "var(--color-background-input)",
  border: "1px solid var(--color-border-divider)",
  borderRadius: 6,
  outline: "none"
};

export function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={fieldLabelStyle}>{label}</label>
      {children}
    </div>
  );
}

/** 文本框：本地态，失焦或回车时提交（空字符串不提交，恢复原值）。 */
export function TextField({
  label,
  value,
  onCommit,
  placeholder
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
}): ReactElement {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (): void => {
    if (text.trim() && text !== value) onCommit(text);
    else setText(value);
  };
  return (
    <Field label={label}>
      <input
        style={inputStyle}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
      />
    </Field>
  );
}

/** 单个数字框：本地文本态，失焦或回车时解析提交；解析失败恢复原值。 */
function NumberBox({
  value,
  onCommit,
  min,
  max,
  step = 0.1,
  ariaLabel
}: {
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel: string;
}): ReactElement {
  const format = (input: number): string => String(Math.round(input * 100) / 100);
  const [text, setText] = useState(format(value));
  useEffect(() => setText(format(value)), [value]);
  const commit = (): void => {
    const parsed = Number.parseFloat(text);
    if (!Number.isFinite(parsed)) {
      setText(format(value));
      return;
    }
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    if (next !== value) onCommit(next);
    else setText(format(value));
  };
  return (
    <input
      type="number"
      aria-label={ariaLabel}
      style={{ ...inputStyle, minWidth: 0 }}
      value={text}
      step={step}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** 三元向量输入（X/Y/Z 三列）。degrees=true 时界面显示角度、内部存弧度（旋转字段用）。 */
export function Vector3Input({
  label,
  value,
  onChange,
  step = 0.1,
  degrees = false,
  min
}: {
  label: string;
  value: DirectorVector3;
  onChange: (value: DirectorVector3) => void;
  step?: number;
  degrees?: boolean;
  min?: number;
}): ReactElement {
  const toDisplay = (radians: number): number =>
    degrees ? (radians * 180) / Math.PI : radians;
  const fromDisplay = (display: number): number =>
    degrees ? (display * Math.PI) / 180 : display;
  const axes = ["X", "Y", "Z"] as const;
  return (
    <Field label={label}>
      <div style={{ display: "flex", gap: 6 }}>
        {axes.map((axis, index) => (
          <div key={axis} style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 11,
                color: "var(--color-text-subtle)",
                marginBottom: 2
              }}
            >
              {axis}
            </div>
            <NumberBox
              ariaLabel={`${label} ${axis}`}
              value={toDisplay(value[index])}
              step={step}
              min={min !== undefined && !degrees ? min : undefined}
              onCommit={(display) => {
                const next: DirectorVector3 = [value[0], value[1], value[2]];
                next[index] = fromDisplay(display);
                onChange(next);
              }}
            />
          </div>
        ))}
      </div>
    </Field>
  );
}

/** 单个数字字段（FOV、数量、间距等）。 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}): ReactElement {
  return (
    <Field label={label}>
      <NumberBox ariaLabel={label} value={value} min={min} max={max} step={step} onCommit={onChange} />
    </Field>
  );
}

/** 下拉框（原生 select，复用现有输入样式）。 */
export function SelectField({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}): ReactElement {
  return (
    <Field label={label}>
      <select
        style={inputStyle}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

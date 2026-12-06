export const LAYOUT_KEY = 'multiab.layout.v1';

export const LAYOUT_SIZES = {
  sourceWidth: { min: 240, max: 460, defaultValue: 296 },
  inspectorWidth: { min: 280, max: 520, defaultValue: 348 },
  sourceEditorHeight: { min: 96, max: 420, defaultValue: 164 },
  sequenceDrawerHeight: { min: 180, max: 720, defaultValue: 340 },
} as const;

export type LayoutSize = keyof typeof LAYOUT_SIZES;
export type LayoutPrefs = Record<LayoutSize, number> & { sourceEditorCollapsed: boolean };

function size(key: LayoutSize, value: unknown): number {
  const { min, max, defaultValue } = LAYOUT_SIZES[key];
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : defaultValue;
}

export function parseLayout(raw: string | null): LayoutPrefs {
  let value: unknown;
  try { value = JSON.parse(raw ?? 'null'); }
  catch { value = null; }
  function read(key: keyof LayoutPrefs): unknown {
    return typeof value === 'object' && value !== null && key in value ? (value as Partial<Record<keyof LayoutPrefs, unknown>>)[key] : undefined;
  }
  return {
    sourceWidth: size('sourceWidth', read('sourceWidth')),
    inspectorWidth: size('inspectorWidth', read('inspectorWidth')),
    sourceEditorHeight: size('sourceEditorHeight', read('sourceEditorHeight')),
    sequenceDrawerHeight: size('sequenceDrawerHeight', read('sequenceDrawerHeight')),
    sourceEditorCollapsed: read('sourceEditorCollapsed') === true,
  };
}

export function loadLayout(): LayoutPrefs {
  try { return parseLayout(localStorage.getItem(LAYOUT_KEY)); }
  catch { return parseLayout(null); }
}

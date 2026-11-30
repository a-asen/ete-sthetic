// Global icon scale. Applied to every AppIcon via the CSS `zoom` property,
// so icons scale proportionally and participate in layout (unlike a CSS
// transform that could clip). Kept independent of the per-pane zoom so the
// user can enlarge just the icons without blowing up the whole UI.

export const MIN_ICON_SCALE = 0.75
export const MAX_ICON_SCALE = 1.5
export const ICON_SCALE_STEP = 0.05
export const DEFAULT_ICON_SCALE = 1
export const ICON_SCALE_KEY = 'ete-sthetic.iconScale'
export const ICON_SCALE_CHANGED_EVENT = 'ete-sthetic:icon-scale-changed'

function clampScale(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_ICON_SCALE
  const clamped = Math.max(
    MIN_ICON_SCALE,
    Math.min(MAX_ICON_SCALE, Math.round(n / ICON_SCALE_STEP) * ICON_SCALE_STEP),
  )
  // Avoid -0 and keep two decimals max.
  return Number(clamped.toFixed(2))
}

export function readIconScale(): number {
  try {
    const raw = localStorage.getItem(ICON_SCALE_KEY)
    if (raw === null) return DEFAULT_ICON_SCALE
    return clampScale(Number(raw))
  } catch {
    return DEFAULT_ICON_SCALE
  }
}

export function applyIconScale(scale: number): void {
  const value = clampScale(scale)
  try {
    document.documentElement.style.setProperty('--app-icon-scale', String(value))
  } catch {
    // not fatal
  }
}

export function applyStoredIconScale(): void {
  applyIconScale(readIconScale())
}

export function writeIconScale(scale: number): void {
  const value = clampScale(scale)
  try {
    localStorage.setItem(ICON_SCALE_KEY, String(value))
  } catch {
    // not fatal
  }
  applyIconScale(value)
  try {
    window.dispatchEvent(
      new CustomEvent(ICON_SCALE_CHANGED_EVENT, { detail: { scale: value } }),
    )
  } catch {
    // not fatal
  }
}

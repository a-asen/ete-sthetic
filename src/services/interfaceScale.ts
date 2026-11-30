// Global interface scale. Applied to top-left navigation and the tasks
// sidebar (multiplied by the per-pane sidebar zoom) so lists and the left
// header group scale together. Kept separate from icon scale, which adjusts
// icons relative to the general interface scale.

export const MIN_INTERFACE_SCALE = 0.75
export const MAX_INTERFACE_SCALE = 1.5
export const INTERFACE_SCALE_STEP = 0.05
export const DEFAULT_INTERFACE_SCALE = 1
export const INTERFACE_SCALE_KEY = 'ete-sthetic.interfaceScale'
export const INTERFACE_SCALE_CHANGED_EVENT = 'ete-sthetic:interface-scale-changed'

function clampScale(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_INTERFACE_SCALE
  const clamped = Math.max(
    MIN_INTERFACE_SCALE,
    Math.min(
      MAX_INTERFACE_SCALE,
      Math.round(n / INTERFACE_SCALE_STEP) * INTERFACE_SCALE_STEP,
    ),
  )
  // Avoid -0 and keep two decimals max.
  return Number(clamped.toFixed(2))
}

export function readInterfaceScale(): number {
  try {
    const raw = localStorage.getItem(INTERFACE_SCALE_KEY)
    if (raw === null) return DEFAULT_INTERFACE_SCALE
    return clampScale(Number(raw))
  } catch {
    return DEFAULT_INTERFACE_SCALE
  }
}

export function applyInterfaceScale(scale: number): void {
  const value = clampScale(scale)
  try {
    document.documentElement.style.setProperty('--app-interface-scale', String(value))
  } catch {
    // not fatal
  }
}

export function applyStoredInterfaceScale(): void {
  applyInterfaceScale(readInterfaceScale())
}

export function writeInterfaceScale(scale: number): void {
  const value = clampScale(scale)
  try {
    localStorage.setItem(INTERFACE_SCALE_KEY, String(value))
  } catch {
    // not fatal
  }
  applyInterfaceScale(value)
  try {
    window.dispatchEvent(
      new CustomEvent(INTERFACE_SCALE_CHANGED_EVENT, { detail: { scale: value } }),
    )
  } catch {
    // not fatal
  }
}

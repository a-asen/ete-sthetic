// Theme persistence + DOM application. Kept tiny so main.tsx can call
// applyStoredTheme() synchronously before React mounts (no flash).

// The concrete theme actually applied to the DOM.
export type Theme = 'dark' | 'light'
// The user's stored preference. 'system' tracks the OS light/dark setting
// live (see watchSystemTheme); the others pin a fixed theme.
export type ThemePref = 'dark' | 'light' | 'system'

const STORAGE_KEY = 'ete-sthetic.theme'

export function readStoredThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    // localStorage unavailable; fall through.
  }
  return 'dark'
}

export function writeStoredThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(STORAGE_KEY, pref)
  } catch {
    // not fatal
  }
}

// The OS's current light/dark setting. Defaults to dark when the query
// is unsupported (matches the app's historical default).
export function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark'
  } catch {
    return 'dark'
  }
}

// Concrete theme for a preference — resolving 'system' against the OS.
export function resolveTheme(pref: ThemePref): Theme {
  return pref === 'system' ? systemTheme() : pref
}

// Effective theme currently in force (preference resolved). Kept for
// callers that just want "is it dark right now".
export function readStoredTheme(): Theme {
  return resolveTheme(readStoredThemePref())
}

// ---- Per-theme brightness/contrast calibration ----------------------
// Each theme gets its own brightness and contrast sliders. Instead of a
// CSS filter (which creates fixed-position containing blocks and breaks
// modals), we recalculate the base palette variables directly.

export interface ThemeCalibration {
  brightness: number
  contrast: number
}

export const DEFAULT_CALIBRATION: ThemeCalibration = {
  brightness: 100,
  contrast: 100,
}

export const MIN_BRIGHTNESS = 80
export const MAX_BRIGHTNESS = 115
export const MIN_CONTRAST = 80
export const MAX_CONTRAST = 120
export const CALIBRATION_STEP = 5

const CALIBRATION_KEY = 'ete-sthetic.theme-calibrations'
export const THEME_CALIBRATIONS_CHANGED_EVENT =
  'ete-sthetic:theme-calibrations-changed'
export const THEME_CHANGED_EVENT = 'ete-sthetic:theme-changed'

const BASE_PALETTES = {
  light: {
    bg: '#f4f3f1',
    surface: '#ffffff',
    surface2: '#faf9f7',
    border: '#e5e2dd',
    borderStrong: '#d7d3cc',
    text: '#272724',
    textMuted: '#6d6b64',
    textFaint: '#817e76',
  },
  dark: {
    bg: '#171816',
    surface: '#20211f',
    surface2: '#292a26',
    border: '#3b3d37',
    borderStrong: '#51534b',
    text: '#ecece5',
    textMuted: '#aaa99f',
    textFaint: '#7d7e75',
  },
} as const

function hexToRgb(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return [r, g, b]
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  const toHex = (c: number) => clampByte(c).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function applyBrightness(
  rgb: [number, number, number],
  brightness: number,
  theme: Theme,
): [number, number, number] {
  const f = brightness / 100
  if (theme === 'light' && f > 1) {
    // Approach white gently instead of multiplying already-bright channels
    // to 255; this preserves the distinction between light surfaces.
    const mix = (f - 1) * 0.5
    return rgb.map((c) => clampByte(c + (255 - c) * mix)) as [number, number, number]
  }
  return rgb.map((c) => clampByte(c * f)) as [number, number, number]
}

function applyContrast(
  rgb: [number, number, number],
  contrast: number,
  pivot = 0.5,
): [number, number, number] {
  // Push channels away from the pivot. Text and dark surfaces use the
  // mid-point; already-bright light surfaces use white so more contrast
  // strengthens their separation instead of clipping every pane to white.
  const k = ((contrast - 100) / 100) * 0.75
  return rgb.map((c) => {
    const v = c / 255
    const nv = pivot + (v - pivot) * (1 + k)
    return clampByte(nv * 255)
  }) as [number, number, number]
}

function calibratedSurfaceColor(
  baseHex: string,
  calibration: ThemeCalibration,
  theme: Theme,
): string {
  let rgb = hexToRgb(baseHex)
  rgb = applyBrightness(rgb, calibration.brightness, theme)
  rgb = applyContrast(rgb, calibration.contrast, theme === 'light' ? 1 : 0.5)
  return rgbToHex(rgb)
}

function calibratedTextColor(
  baseHex: string,
  contrast: number,
): string {
  const rgb = applyContrast(hexToRgb(baseHex), contrast)
  return rgbToHex(rgb)
}

function applyThemeCalibration(
  theme: Theme,
  calibration: ThemeCalibration,
) {
  const base = BASE_PALETTES[theme]
  const root = document.documentElement
  root.style.setProperty(
    '--color-bg',
    calibratedSurfaceColor(base.bg, calibration, theme),
  )
  root.style.setProperty(
    '--color-surface',
    calibratedSurfaceColor(base.surface, calibration, theme),
  )
  root.style.setProperty(
    '--color-surface-2',
    calibratedSurfaceColor(base.surface2, calibration, theme),
  )
  root.style.setProperty(
    '--color-border',
    calibratedSurfaceColor(base.border, calibration, theme),
  )
  root.style.setProperty(
    '--color-border-strong',
    calibratedSurfaceColor(base.borderStrong, calibration, theme),
  )
  root.style.setProperty(
    '--color-text',
    calibratedTextColor(base.text, calibration.contrast),
  )
  root.style.setProperty(
    '--color-text-muted',
    calibratedTextColor(base.textMuted, calibration.contrast),
  )
  root.style.setProperty(
    '--color-text-faint',
    calibratedTextColor(base.textFaint, calibration.contrast),
  )
}

export function clampCalibration(
  c: Partial<ThemeCalibration>,
): ThemeCalibration {
  const clean = (value: number | undefined, fallback: number, min: number, max: number) => {
    const finite = typeof value === 'number' && Number.isFinite(value) ? value : fallback
    const stepped = Math.round(finite / CALIBRATION_STEP) * CALIBRATION_STEP
    return Math.max(min, Math.min(max, stepped))
  }
  return {
    brightness: clean(
      c.brightness,
      DEFAULT_CALIBRATION.brightness,
      MIN_BRIGHTNESS,
      MAX_BRIGHTNESS,
    ),
    contrast: clean(
      c.contrast,
      DEFAULT_CALIBRATION.contrast,
      MIN_CONTRAST,
      MAX_CONTRAST,
    ),
  }
}

export function readThemeCalibration(theme: Theme): ThemeCalibration {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const entry = parsed[theme]
      if (entry && typeof entry === 'object') {
        return clampCalibration(entry as Partial<ThemeCalibration>)
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return { ...DEFAULT_CALIBRATION }
}

export function writeThemeCalibration(
  theme: Theme,
  calibration: ThemeCalibration,
) {
  const clamped = clampCalibration(calibration)
  let existing: Partial<Record<Theme, ThemeCalibration>> = {}
  try {
    const parsed = JSON.parse(localStorage.getItem(CALIBRATION_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object') existing = parsed
  } catch {
    // Replace corrupt storage with a fresh calibration map.
  }
  try {
    localStorage.setItem(
      CALIBRATION_KEY,
      JSON.stringify({ ...existing, [theme]: clamped }),
    )
  } catch {
    // not fatal
  }
  window.dispatchEvent(
    new CustomEvent(THEME_CALIBRATIONS_CHANGED_EVENT, {
      detail: { theme, calibration: clamped },
    }),
  )
}

export function resetThemeCalibration(theme: Theme) {
  writeThemeCalibration(theme, { ...DEFAULT_CALIBRATION })
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  applyThemeCalibration(theme, readThemeCalibration(theme))
  window.dispatchEvent(
    new CustomEvent(THEME_CHANGED_EVENT, { detail: { theme } }),
  )
}

export function applyStoredTheme(): Theme {
  const t = resolveTheme(readStoredThemePref())
  applyTheme(t)
  return t
}

// Re-apply the theme when the OS light/dark setting changes, but only
// while the stored preference is 'system'. Returns an unsubscribe.
// Called once at startup; lives for the app's lifetime.
export function watchSystemTheme(
  onChange?: (theme: Theme) => void,
): () => void {
  let mql: MediaQueryList
  try {
    mql = window.matchMedia('(prefers-color-scheme: light)')
  } catch {
    return () => {}
  }
  const handler = () => {
    if (readStoredThemePref() !== 'system') return
    const t = systemTheme()
    applyTheme(t)
    onChange?.(t)
  }
  mql.addEventListener('change', handler)
  return () => mql.removeEventListener('change', handler)
}

// ---- Accent colour --------------------------------------------------
// Optional user override of the theme's accent. Stored as #rrggbb (or
// null = use the theme default). Applied as inline custom properties on
// <html>, which beat the stylesheet's :root / [data-theme] values.

const ACCENT_KEY = 'ete-sthetic.accent'

export function readStoredAccent(): string | null {
  try {
    const v = localStorage.getItem(ACCENT_KEY)
    if (v && /^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase()
  } catch {
    // ignore
  }
  return null
}

export function writeStoredAccent(hex: string | null) {
  try {
    if (hex) localStorage.setItem(ACCENT_KEY, hex)
    else localStorage.removeItem(ACCENT_KEY)
  } catch {
    // not fatal
  }
}

// Derive the "soft" tint used for large accent-washed surfaces
// (--color-accent-soft). Desaturated and slightly darkened relative to
// the raw accent so the tint stays close to neutral across accent
// choices — a saturated accent hue otherwise visibly re-tints big
// surfaces (~60 usages) and the whole app feels hypersensitive to the
// colour pick. Vivid accents keep living on --color-accent itself
// (buttons, rings, focus, the sync pill).
export function accentSoftFromHex(hex: string, alpha = 0.14): string {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0)
        break
      case g:
        h = (b - r) / d + 2
        break
      default:
        h = (r - g) / d + 4
    }
    h /= 6
  }
  // Halve the saturation, ease lightness toward the neutral mid.
  s *= 0.5
  const lSoft = l * 0.85 + 0.075
  const q = lSoft < 0.5
    ? lSoft * (1 + s)
    : lSoft + s - lSoft * s
  const p = 2 * lSoft - q
  const channel = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const to255 = (t: number) => Math.round(channel(t) * 255)
  return `rgba(${to255(h + 1 / 3)}, ${to255(h)}, ${to255(h - 1 / 3)}, ${alpha})`
}

export function applyAccent(hex: string | null) {
  const root = document.documentElement
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    root.style.setProperty('--color-accent', hex)
    root.style.setProperty('--color-accent-soft', accentSoftFromHex(hex))
  } else {
    root.style.removeProperty('--color-accent')
    root.style.removeProperty('--color-accent-soft')
  }
}

export function applyStoredAccent(): string | null {
  const a = readStoredAccent()
  applyAccent(a)
  return a
}

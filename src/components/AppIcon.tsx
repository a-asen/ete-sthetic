// Inline SVG icons used throughout the app. Some paths are derived from
// Lucide (ISC) / Feather (MIT); see the root NOTICE file for full license
// text and attribution.

export type AppIconName =
  | 'home'
  | 'tasks'
  | 'calendar'
  | 'contacts'
  | 'wrench'
  | 'sync'
  | 'filter'
  | 'sort'
  | 'plus'
  | 'sliders'
  | 'help'
  | 'pin'
  | 'pinOff'

interface AppIconProps {
  name: AppIconName
  className?: string
  spin?: boolean
  filled?: boolean
}

const PIN_PATH = (
  <>
    <path d="M12 17v5" />
    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
  </>
)

const PIN_OFF_PATH = (
  <>
    <path d="M12 17v5" />
    <path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89" />
    <path d="m2 2 20 20" />
    <path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11" />
  </>
)

const ICON_PATHS: Record<AppIconName, React.ReactNode> = {
  home: (
    <>
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </>
  ),
  tasks: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
  contacts: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
    </>
  ),
  wrench: (
    <>
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z" />
    </>
  ),
  sync: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20 4v6h-6" />
    </>
  ),
  filter: <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />,
  sort: (
    <>
      <path d="M4 16V4M4 16l-3-3M4 16l3-3" />
      <path d="M10 6h10M10 12h7M10 18h4" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h3M14 7h6" />
      <circle cx="9" cy="7" r="2" />
      <path d="M4 12h7M16 12h4" />
      <circle cx="13" cy="12" r="2" />
      <path d="M4 17h5M13 17h7" />
      <circle cx="11" cy="17" r="2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </>
  ),
  pin: PIN_PATH,
  pinOff: PIN_OFF_PATH,
}

export function AppIcon({ name, className, spin, filled }: AppIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      preserveAspectRatio="xMidYMid meet"
      className={[
        'shrink-0',
        spin ? 'animate-spin' : '',
        className || 'h-5 w-5',
      ].join(' ')}
      aria-hidden="true"
      style={{ zoom: 'var(--app-icon-scale, 1)' }}
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

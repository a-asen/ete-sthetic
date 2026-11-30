export type AppIconName =
  | 'home'
  | 'tasks'
  | 'calendar'
  | 'contacts'
  | 'settings'
  | 'sync'
  | 'filter'
  | 'sort'
  | 'plus'
  | 'sliders'
  | 'help'

interface AppIconProps {
  name: AppIconName
  className?: string
  spin?: boolean
}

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
  settings: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1.29 1.86 2 2 0 0 1-2.11-.36l-.25-.25a2 2 0 0 0-2.83 0l-.42.42a2 2 0 0 0 0 2.83l.25.25a2 2 0 0 1 .36 2.11 2 2 0 0 1-1.86 1.29H2.67a2 2 0 0 0-2 2v.44a2 2 0 0 0 2 2h.18a2 2 0 0 1 1.86 1.29 2 2 0 0 1-.36 2.11l-.25.25a2 2 0 0 0 0 2.83l.42.42a2 2 0 0 0 2.83 0l.25-.25a2 2 0 0 1 2.11-.36 2 2 0 0 1 1.29 1.86v.18a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1.29-1.86 2 2 0 0 1 2.11.36l.25.25a2 2 0 0 0 2.83 0l.42-.42a2 2 0 0 0 0-2.83l-.25-.25a2 2 0 0 1-.36-2.11 2 2 0 0 1 1.86-1.29h.18a2 2 0 0 0 2-2v-.44a2 2 0 0 0-2-2h-.18a2 2 0 0 1-1.86-1.29 2 2 0 0 1 .36-2.11l.25-.25a2 2 0 0 0 0-2.83l-.42-.42a2 2 0 0 0-2.83 0l-.25.25a2 2 0 0 1-2.11.36 2 2 0 0 1-1.29-1.86V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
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
}

export function AppIcon({ name, className, spin }: AppIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={[
        'shrink-0',
        spin ? 'animate-spin' : '',
        className || 'h-5 w-5',
      ].join(' ')}
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

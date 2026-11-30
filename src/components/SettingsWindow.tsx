import { useEffect, useMemo, useRef, useState } from 'react'
import { setSectionOpen } from '../services/settingsSections'

interface SectionRef {
  id: string
  label: string
}

const GROUP_LABELS: Record<string, string> = {
  shared: 'General',
  tasks: 'Tasks',
  calendar: 'Calendar',
  contacts: 'Contacts',
}

interface Props {
  title: string
  // Left-nav entries. Each `id` must match a `data-section-id` attribute
  // somewhere inside `children` — `SettingsSection` already emits this
  // when its `id` prop matches.
  sections: readonly SectionRef[]
  onClose: () => void
  children: React.ReactNode
}

// Full-window settings overlay. Used as the "More settings…" path off
// the per-module settings popovers when the popover gets too dense for
// the small floating frame. Layout: header + left-side grouped hierarchy
// nav (clickable, scrolls the right pane) + scrollable right pane that
// holds the actual section content. Sections are collapsible; clicking a
// nav item expands the target section before scrolling to it.
export function SettingsWindow({ title, sections, onClose, children }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [activeId, setActiveId] = useState<string | null>(
    sections[0]?.id ?? null,
  )

  // Esc closes; click on the backdrop closes (the inner card stops
  // propagation so clicking inside the window doesn't dismiss).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Track which section the user is currently looking at so the left
  // nav highlights it. IntersectionObserver fires on every scroll tick;
  // we pick the topmost intersecting section as "active".
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    const nodes = Array.from(
      root.querySelectorAll<HTMLElement>('[data-section-id]'),
    )
    if (nodes.length === 0) return
    const visible = new Map<string, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.sectionId
          if (!id) continue
          if (e.isIntersecting) visible.set(id, e.intersectionRatio)
          else visible.delete(id)
        }
        // Topmost visible section wins — use the order in the DOM so
        // the highlight tracks the user's reading position.
        for (const node of nodes) {
          const id = node.dataset.sectionId
          if (id && visible.has(id)) {
            setActiveId(id)
            return
          }
        }
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] },
    )
    for (const node of nodes) observer.observe(node)
    return () => observer.disconnect()
  }, [children])

  const scrollTo = (id: string) => {
    // Expand the section first so scrolling reveals its content rather
    // than just the collapsed header.
    setSectionOpen(id, true)
    const root = scrollRef.current
    if (!root) return
    const target = root.querySelector<HTMLElement>(
      `[data-section-id="${CSS.escape(id)}"]`,
    )
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setActiveId(id)
    }
  }

  const navItems = useMemo(() => sections, [sections])

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: SectionRef[] }>()
    for (const s of navItems) {
      const prefix = s.id.split('.')[0] ?? 'shared'
      if (!map.has(prefix)) {
        map.set(prefix, {
          label: GROUP_LABELS[prefix] ?? prefix,
          items: [],
        })
      }
      map.get(prefix)!.items.push(s)
    }
    return Array.from(map.entries()).map(([prefix, { label, items }]) => ({
      prefix,
      label,
      items,
    }))
  }, [navItems])

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div className="flex h-[min(760px,88vh)] w-[min(1040px,94vw)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl ring-1 ring-border/60">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-md px-2 py-1 text-text-faint transition-colors hover:bg-surface-2 hover:text-text"
          >
            ✕
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label={`${title} sections`}
            className="w-52 shrink-0 overflow-y-auto border-r-2 border-border-strong bg-surface-2/60 py-3"
          >
            <ul className="space-y-2">
              {groups.map(({ prefix, label, items }) => {
                const expanded = expandedGroups[prefix] ?? true
                const toggle = () =>
                  setExpandedGroups((prev) => ({
                    ...prev,
                    [prefix]: !(prev[prefix] ?? true),
                  }))
                return (
                  <li key={prefix}>
                    <div className="flex items-center justify-between px-3 py-1">
                      <button
                        type="button"
                        onClick={toggle}
                        aria-expanded={expanded}
                        className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-faint transition-colors hover:text-text-muted"
                      >
                        <span
                          aria-hidden
                          className={`text-[10px] transition-transform ${
                            expanded ? 'rotate-90' : ''
                          }`}
                        >
                          ▸
                        </span>
                        {label}
                      </button>
                      <button
                        type="button"
                        onClick={toggle}
                        aria-expanded={expanded}
                        className="text-[10px] text-text-faint transition-colors hover:text-text-muted"
                      >
                        {expanded ? 'Collapse' : 'Expand'}
                      </button>
                    </div>
                    {expanded && (
                      <ul>
                        {items.map((s) => (
                          <li key={s.id}>
                            <button
                              type="button"
                              onClick={() => scrollTo(s.id)}
                              style={
                                activeId === s.id
                                  ? {
                                      boxShadow:
                                        'inset 2px 0 0 0 var(--color-accent)',
                                    }
                                  : undefined
                              }
                              className={`flex w-full items-center px-4 py-2 text-left text-sm transition-colors ${
                                activeId === s.id
                                  ? 'bg-surface-2 font-medium text-text'
                                  : 'text-text-muted hover:bg-surface-2 hover:text-text'
                              }`}
                            >
                              {s.label}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-5"
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

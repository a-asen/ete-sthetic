import { useEffect, useRef, useState } from 'react'

interface Props {
  // Currently-anchored year/month, highlighted in the grid.
  year: number
  month: number
  // Pick a month. The caller jumps the anchor to that month (keeping the
  // day-of-month where possible) in the currently displayed year.
  onPick: (year: number, month: number) => void
  onClose: () => void
}

const MONTHS = Array.from({ length: 12 }, (_, m) =>
  new Date(2000, m, 1).toLocaleDateString([], { month: 'short' }),
)

// Month grid opened from the month part of the toolbar title. The header
// pages the year so a distant month is two clicks away: shift the year,
// then click the month.
export function MonthPickerPopover({
  year,
  month,
  onPick,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pickerYear, setPickerYear] = useState(year)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('[data-cal-title-toggle]')) return
      if (!ref.current?.contains(t)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="absolute left-0 top-full z-40 mt-1 w-[14rem] rounded-md border border-border bg-surface p-2 shadow-lg"
    >
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setPickerYear((y) => y - 1)}
          className="rounded px-1.5 text-text-muted hover:bg-surface-2"
          aria-label="Previous year"
        >
          ‹
        </button>
        <span className="text-xs font-semibold text-text-muted">
          {pickerYear}
        </span>
        <button
          type="button"
          onClick={() => setPickerYear((y) => y + 1)}
          className="rounded px-1.5 text-text-muted hover:bg-surface-2"
          aria-label="Next year"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-3 gap-0.5">
        {MONTHS.map((label, m) => {
          const isCurrent = pickerYear === year && m === month
          return (
            <button
              key={label}
              type="button"
              onClick={() => {
                onPick(pickerYear, m)
                onClose()
              }}
              className={`rounded px-1 py-1.5 text-xs ${
                isCurrent
                  ? 'bg-accent-soft text-accent'
                  : 'text-text-muted hover:bg-surface-2'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

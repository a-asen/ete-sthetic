import { useEffect, useRef, useState } from 'react'
import {
  dayKey,
  isoWeek,
  monthGridDays,
  sameDay,
  startOfDay,
} from '../../services/caldate'

const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

interface Props {
  // Day the calendar is currently anchored/selected on. The popover opens
  // on this month and highlights this day.
  anchor: Date
  selected: Date
  today: Date
  showWeekNum: boolean
  onPick: (day: Date) => void
  onClose: () => void
}

// Mini-month day picker opened from the day part of the toolbar title.
// Mirrors the sidebar's compact month grid: page months with ‹/› and
// click a day to navigate to it (the caller keeps the current view).
export function DayPickerPopover({
  anchor,
  selected,
  today,
  showWeekNum,
  onPick,
  onClose,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [month, setMonth] = useState(
    () => new Date(anchor.getFullYear(), anchor.getMonth(), 1),
  )
  const days = monthGridDays(month)
  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      // Don't close when clicking any title segment; that segment's click
      // handler decides whether to switch popovers or close.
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
      className="absolute left-0 top-full z-40 mt-1 w-[15rem] rounded-md border border-border bg-surface p-2 shadow-lg"
    >
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() =>
            setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
          }
          className="rounded px-1.5 text-text-muted hover:bg-surface-2"
          aria-label="Previous month"
        >
          ‹
        </button>
        <span className="text-xs font-semibold text-text-muted">
          {month.toLocaleDateString([], { month: 'long', year: 'numeric' })}
        </span>
        <button
          type="button"
          onClick={() =>
            setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
          }
          className="rounded px-1.5 text-text-muted hover:bg-surface-2"
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div
        className={`grid gap-px text-center text-[10px] text-text-faint ${
          showWeekNum ? 'grid-cols-8' : 'grid-cols-7'
        }`}
      >
        {showWeekNum && <div className="pb-1" />}
        {DOW.map((d, i) => (
          <div key={i} className="pb-1">
            {d}
          </div>
        ))}
        {weeks.flatMap((week) => [
          ...(showWeekNum
            ? [
                <div
                  key={`wk-${dayKey(week[0])}`}
                  className="flex aspect-square items-center justify-center tabular-nums opacity-70"
                >
                  {isoWeek(week[0])}
                </div>,
              ]
            : []),
          ...week.map((day) => {
            const inMonth = day.getMonth() === month.getMonth()
            const isToday = sameDay(day, today)
            const isSelected = sameDay(day, selected)
            return (
              <button
                key={dayKey(day)}
                type="button"
                onClick={() => {
                  onPick(startOfDay(day))
                  onClose()
                }}
                className={`aspect-square rounded-[3px] text-[11px] ${
                  isToday
                    ? 'bg-accent font-semibold text-bg'
                    : isSelected
                      ? 'bg-accent-soft text-accent'
                      : inMonth
                        ? 'text-text-muted hover:bg-surface-2'
                        : 'text-text-faint/50 hover:bg-surface-2'
                }`}
              >
                {day.getDate()}
              </button>
            )
          }),
        ])}
      </div>
    </div>
  )
}

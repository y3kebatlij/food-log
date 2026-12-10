// A thin progress bar. Purely visual: the numbers next to it carry the meaning in text.
export function ProgressBar({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="bar" aria-hidden="true">
      <div className={`bar-fill${over ? ' is-over' : ''}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

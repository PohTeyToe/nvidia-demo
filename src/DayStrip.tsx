import type { Frame, Hit } from './sim'

// The shown day as a strip: green while a copy answers, amber while one starts,
// grey while it sleeps. Red ticks are messages that got an error. Tap to jump there;
// on "Your day", tap to add a message at that time.
interface Props {
  frames: Frame[]
  hits: Hit[]
  t: number // seconds into the day
  own: boolean
  onSeek: (s: number) => void
  onAdd: (minute: number) => void
  onClear: () => void
}

const DAY = 86400

export function DayStrip({ frames, hits, t, own, onSeek, onAdd, onClear }: Props) {
  const segs: { from: number; to: number; kind: string }[] = []
  for (const f of frames) {
    const kind = f.copies === 0 ? 'off' : f.ready === 0 ? 'starting' : f.quiet ? 'quiet' : 'busy'
    const s = f.t % DAY
    const lastSeg = segs[segs.length - 1]
    if (lastSeg && lastSeg.kind === kind) lastSeg.to = s + 30
    else segs.push({ from: s, to: s + 30, kind })
  }
  const errs = hits.filter((h) => !h.ok)
  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const s = Math.max(0, Math.min(DAY - 1, ((e.clientX - r.left) / r.width) * DAY))
    if (own) onAdd(Math.round(s / 60))
    onSeek(s)
  }
  return (
    <div className="strip">
      <div
        className={`strip-bar ${own ? 'own' : ''}`}
        onClick={pick}
        role="slider"
        tabIndex={0}
        aria-label={own ? 'Your day. Tap to add a message at that time.' : 'The day. Tap to jump to a time.'}
        aria-valuemin={0}
        aria-valuemax={24}
        aria-valuenow={Math.floor(t / 3600)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek(Math.min(DAY - 1, t + 1800))
          if (e.key === 'ArrowLeft') onSeek(Math.max(0, t - 1800))
          if (own && (e.key === 'Enter' || e.key === ' ')) onAdd(Math.round(t / 60))
        }}
      >
        {segs.map((s, i) => (
          <span key={i} className={`seg ${s.kind}`} style={{ left: `${(s.from / DAY) * 100}%`, width: `${((s.to - s.from) / DAY) * 100}%` }} />
        ))}
        {errs.map((h, i) => (
          <span key={i} className="err" style={{ left: `${((h.t % DAY) / DAY) * 100}%` }} />
        ))}
        <span className="head" style={{ left: `${(t / DAY) * 100}%` }} />
      </div>
      <div className="strip-axis" aria-hidden="true">
        <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
      </div>
      <div className="legend">
        <span><i className="busy" />answering</span>
        <span><i className="quiet" />on, nobody using it</span>
        <span><i className="starting" />waking</span>
        <span><i className="off" />asleep</span>
        <span><i className="err" />error</span>
        {own && (
          <button type="button" className="link" onClick={onClear}>clear my messages</button>
        )}
      </div>
    </div>
  )
}

import type { Frame, Hit } from './sim'

// The measured week, hour by hour: a lamp per hour that shows whether a GPU was held
// while someone used it, held with nobody on (a coin), or given back (dark).
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const W = 640
const LEFT = 52
const CELL = (W - LEFT - 8) / 24
const ROW = 30

export function WeekGrid({ frames, hits }: { frames: Frame[]; hits: Hit[] }) {
  const cells: { busy: number; idle: number; off: number; err: boolean }[] = Array.from({ length: 7 * 24 }, () => ({
    busy: 0,
    idle: 0,
    off: 0,
    err: false,
  }))
  for (const f of frames) {
    const c = cells[Math.floor(f.t / 3600)]
    if (!c) continue
    if (f.copies === 0) c.off++
    else if (f.quiet) c.idle++
    else c.busy++
  }
  for (const h of hits) if (!h.ok && cells[Math.floor(h.t / 3600)]) cells[Math.floor(h.t / 3600)].err = true
  const H = 7 * ROW + 28
  return (
    <figure className="week">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The week hour by hour: recent activity, GPU held with nobody on, or asleep">
        {[0, 6, 12, 18, 24].map((h) => (
          <text key={h} x={LEFT + h * CELL} y={14} fontSize={15} fill="#55607a" textAnchor={h === 24 ? 'end' : 'middle'}>
            {String(h).padStart(2, '0')}
          </text>
        ))}
        {DAYS.map((d, di) => (
          <g key={d} transform={`translate(0 ${24 + di * ROW})`}>
            <text x={0} y={ROW / 2 + 5} fontSize={15} fontWeight={700} fill="#1d2433">{d}</text>
            {Array.from({ length: 24 }, (_, h) => {
              const c = cells[di * 24 + h]
              const n = c.busy + c.idle + c.off || 1
              const kind = c.busy / n >= 0.25 ? 'busy' : c.idle >= c.off ? 'idle' : 'off'
              const x = LEFT + h * CELL
              return (
                <g key={h}>
                  <rect x={x + 1.5} y={2} width={CELL - 3} height={ROW - 4} rx={5}
                    fill={kind === 'busy' ? '#7cc85a' : kind === 'idle' ? '#ffd34d' : '#2b3550'} />
                  {kind === 'idle' && (
                    <text x={x + CELL / 2} y={ROW / 2 + 4} fontSize={15} fontWeight={800} fill="#a0521d" textAnchor="middle">$</text>
                  )}
                  {c.err && <circle cx={x + CELL - 5} cy={6} r={3.6} fill="#d4452f" stroke="#fff" strokeWidth={1} />}
                </g>
              )
            })}
          </g>
        ))}
      </svg>
      <figcaption className="legend">
        <span><i className="busy" />recent activity or replies in flight</span>
        <span><i className="quiet" />GPU held, nobody on</span>
        <span><i className="off" />asleep, GPU given back</span>
        <span><i className="err" />an error reply that hour</span>
        <span className="small">Green needs activity in at least a quarter of the hour; otherwise the more common of idle and asleep shows.</span>
      </figcaption>
    </figure>
  )
}

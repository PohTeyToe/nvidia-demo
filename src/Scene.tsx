import { useMemo } from 'react'
import type { Frame, Hit, ScenarioId } from './sim'

// One day, drawn: the people on the left send messages down the street to the GPU
// cabinet on the right. A copy of the model that is awake has spinning fans; one that
// is starting blinks amber; when there are no copies the cabinet sleeps and a message
// bounces back as an error.

interface Props {
  t: number // seconds since Monday 00:00
  frame: Frame
  hits: Hit[] // hits of the shown day
  scenario: ScenarioId
  quietDollarsToday: number
  playing: boolean
  lit: number // share of people around, 0..1
  slow: boolean // the clock is in slow motion
}

const W = 640
const DOORS = [166, 206, 246, 286] // y of the four nginx doors
const H = 420

function skyColors(h: number): [string, string] {
  // night, dawn, day, dusk
  if (h < 5.5 || h >= 21) return ['#24325e', '#3d4f86']
  if (h < 7.5) return ['#7f8fc9', '#f6c39a']
  if (h < 17.5) return ['#8fd0f5', '#e6f6ff']
  if (h < 19.5) return ['#7d86c7', '#f7b38c']
  return ['#3a4677', '#6b6fa8']
}

export function hourOf(t: number) {
  return ((t % 86400) + 86400) % 86400 / 3600
}

function Building({ scenario, lit, night }: { scenario: ScenarioId; lit: number; night: boolean }) {
  // lit: 0..1 share of windows with someone at work
  const win = (i: number, x: number, y: number, w = 14, h = 16) => {
    const on = ((i * 7919) % 100) / 100 < lit
    return (
      <rect key={i} x={x} y={y} width={w} height={h} rx={2}
        fill={on ? '#ffd66b' : night ? '#3b4a7a' : '#bfe3f7'}
        stroke={on ? '#f3b93c' : 'none'} />
    )
  }
  if (scenario === 'office' || scenario === 'own') {
    const cells = []
    for (let r = 0; r < 7; r++) for (let c = 0; c < 4; c++) cells.push(win(r * 4 + c, 52 + c * 24, 118 + r * 26))
    return (
      <g>
        <rect x={40} y={100} width={110} height={220} rx={4} fill={night ? '#4b5d93' : '#5b8fd6'} />
        <rect x={40} y={100} width={110} height={10} fill={night ? '#3b4a7a' : '#3f73bd'} />
        {cells}
        <rect x={82} y={290} width={26} height={30} rx={2} fill="#2c3e6b" />
        <text x={95} y={92} textAnchor="middle" fontSize={11} fontWeight={700} fill={night ? '#c9d3f5' : '#28406e'}>
          {scenario === 'own' ? 'YOUR USERS' : 'HELP DESK'}
        </text>
      </g>
    )
  }
  if (scenario === 'evening') {
    const houses = [0, 1, 2]
    return (
      <g>
        {houses.map((i) => {
          const x = 24 + i * 46
          const y = 210 - (i % 2) * 14
          return (
            <g key={i}>
              <path d={`M${x} ${y} L${x + 21} ${y - 24} L${x + 42} ${y} Z`} fill={['#e46b5d', '#f19a4b', '#c95f8f'][i]} />
              <rect x={x + 3} y={y} width={36} height={320 - y} fill={night ? '#6d6aa6' : '#f3e3c8'} />
              {win(i * 3, x + 8, y + 18, 10, 12)}
              {win(i * 3 + 1, x + 24, y + 18, 10, 12)}
              {win(i * 3 + 2, x + 8, y + 50, 10, 12)}
              <rect x={x + 24} y={y + 74} width={10} height={320 - y - 74} fill="#7a4b3a" />
            </g>
          )
        })}
        <text x={93} y={168} textAnchor="middle" fontSize={11} fontWeight={700} fill={night ? '#c9d3f5' : '#28406e'}>EVENING USERS</text>
      </g>
    )
  }
  // global: a globe over a low skyline
  return (
    <g>
      <circle cx={95} cy={170} r={62} fill="#62b6e8" stroke="#2f7fb8" strokeWidth={3} />
      <path d="M60 140 q20 -18 40 -6 q12 8 6 22 q-10 14 -30 10 q-18 -6 -16 -26z" fill="#7fcf7a" />
      <path d="M108 180 q18 -10 30 4 q6 14 -8 24 q-16 6 -26 -6 q-6 -12 4 -22z" fill="#7fcf7a" />
      <ellipse cx={95} cy={170} rx={62} ry={22} fill="none" stroke="#2f7fb8" strokeOpacity={0.5} />
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} cx={60 + i * 18} cy={150 + ((i * 37) % 50)} r={3.5}
          fill={((i * 13) % 10) / 10 < lit ? '#ffd66b' : '#cfe9f8'} />
      ))}
      <rect x={30} y={262} width={130} height={58} fill={night ? '#4b5d93' : '#8aa9d8'} />
      <text x={95} y={92} textAnchor="middle" fontSize={11} fontWeight={700} fill={night ? '#c9d3f5' : '#28406e'}>USERS WORLDWIDE</text>
    </g>
  )
}

function Sled({ y, state, playing }: { y: number; state: 'off' | 'starting' | 'ready'; playing: boolean }) {
  const fan = (cx: number) => (
    <g transform={`translate(${cx} ${y + 22})`}>
      <circle r={13} fill={state === 'off' ? '#5a6274' : '#2b3446'} />
      <g className={state === 'ready' && playing ? 'spin' : ''}>
        {[0, 72, 144, 216, 288].map((a) => (
          <path key={a} d="M0 0 Q 4 -6 0 -11 Q -3 -6 0 0" fill={state === 'off' ? '#7b8394' : '#9fe870'} transform={`rotate(${a})`} />
        ))}
      </g>
      <circle r={2.5} fill="#1d2433" />
    </g>
  )
  return (
    <g>
      <rect x={470} y={y} width={130} height={44} rx={5} fill={state === 'off' ? '#8a93a6' : '#3a4458'} stroke="#1d2433" strokeWidth={2} />
      {fan(495)}
      {fan(527)}
      <rect x={550} y={y + 10} width={38} height={8} rx={2} fill={state === 'off' ? '#6f788b' : '#76b900'} />
      <text x={569} y={y + 34} textAnchor="middle" fontSize={9} fontWeight={700} fill={state === 'off' ? '#c9ced8' : '#e9f6d6'}>GPU</text>
      <circle cx={592} cy={y + 34} r={3.5}
        className={state === 'starting' && playing ? 'blink' : ''}
        fill={state === 'ready' ? '#7cf06a' : state === 'starting' ? '#ffb020' : '#4b5263'} />
    </g>
  )
}

export function Scene({ t, frame, hits, scenario, quietDollarsToday, playing, lit, slow }: Props) {
  const h = hourOf(t)
  const night = h < 6 || h >= 20.5
  const [top, bottom] = skyColors(h)
  // packets in flight: hits from the last ~12 simulated minutes
  const PACKET = 2400
  const ERR = 75
  const packets = useMemo(
    () => hits.filter((x) => x.t <= t && x.t > t - (x.ok ? PACKET : ERR)).slice(-10),
    [hits, t],
  )
  // one 502 tag at a time: the newest message that has bounced off its door
  const newestErr = packets.filter((x) => !x.ok && ((t - x.t) / ERR) * 2.2 > 1).pop()?.t
  const slots = [0, 1, 2]
  const asleep = frame.copies === 0
  const sunA = ((h - 6) / 12) * Math.PI
  const sunX = 330 - Math.cos(sunA) * 200
  const sunY = 150 - Math.sin(sunA) * 110

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`The GPU cabinet at ${Math.floor(h)}:00: ${frame.copies} copies of the model on, ${frame.ready} ready.`}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} rx={18} fill="url(#sky)" />
      {h >= 6 && h <= 18 ? (
        <circle cx={sunX} cy={sunY} r={22} fill="#ffd34d" />
      ) : (
        <g>
          <circle cx={540} cy={60} r={16} fill="#f4f1d0" />
          <circle cx={548} cy={54} r={14} fill={top} />
          {[[80, 40], [200, 70], [300, 30], [420, 90], [610, 120]].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={1.6} fill="#fff" opacity={0.8} />
          ))}
        </g>
      )}
      {/* hills and street */}
      <path d={`M0 300 Q160 250 320 290 T640 280 V${H} H0Z`} fill={night ? '#3f6b5a' : '#9ad48a'} />
      <rect x={0} y={318} width={W} height={46} fill={night ? '#3b4256' : '#5d6578'} />
      <path d="M0 341 H640" stroke="#f4f1d0" strokeWidth={3} strokeDasharray="22 18" opacity={0.7} />
      <rect x={0} y={364} width={W} height={56} rx={0} fill={night ? '#2f5a4a' : '#86c477'} />

      <Building scenario={scenario} lit={lit} night={night} />

      {/* GPU cabinet */}
      <g>
        <rect x={452} y={112} width={166} height={208} rx={10} fill="#e9edf5" stroke="#1d2433" strokeWidth={3} />
        <rect x={452} y={112} width={166} height={26} rx={10} fill="#1d2433" />
        <text x={535} y={130} textAnchor="middle" fontSize={11} fontWeight={800} fill="#cfe9a8" letterSpacing={1}>
          MODEL SERVER
        </text>
        {slots.map((i) => {
          const state = i < frame.ready ? 'ready' : i < frame.copies ? 'starting' : 'off'
          return <Sled key={i} y={150 + i * 54} state={state} playing={playing} />
        })}
        {asleep && (
          <g className={playing ? 'float' : ''}>
            <text x={600} y={104} fontSize={22} fontWeight={800} fill="#ffffff" stroke="#1d2433" strokeWidth={0.8}>z</text>
            <text x={614} y={88} fontSize={16} fontWeight={800} fill="#ffffff" stroke="#1d2433" strokeWidth={0.8}>z</text>
          </g>
        )}
      </g>

      {/* nginx: the cluster's front doors. The bell lights while the wake trigger can see a
          request that came through that door (the last 5 minutes). */}
      <g>
        <rect x={364} y={134} width={72} height={18} rx={5} fill="#1d2433" />
        <text x={400} y={147} textAnchor="middle" fontSize={11} fontWeight={800} fill="#ffd34d" letterSpacing={1}>NGINX</text>
        {DOORS.map((y, d) => {
          const rung = hits.some((x) => x.door === d && x.counted && x.t <= t && x.t > t - 300)
          return (
            <g key={d}>
              <rect x={372} y={y - 17} width={50} height={34} rx={6} fill="#f6efe2" stroke="#1d2433" strokeWidth={2} />
              <rect x={386} y={y - 11} width={20} height={28} rx={2} fill="#a86b3c" />
              <circle cx={401} cy={y + 3} r={2} fill="#ffd34d" />
              <g transform={`translate(381 ${y - 7})`}>
                <text className="zoom" textAnchor="middle" dominantBaseline="middle" fontSize={9} fontWeight={800} fill="#1d2433">{d + 1}</text>
              </g>
              <circle cx={432} cy={y - 10} r={6} fill={rung ? '#ffd34d' : '#9aa3b5'} stroke="#1d2433" strokeWidth={1.4} />
              {rung && <circle cx={432} cy={y - 10} r={10} fill="none" stroke="#ffd34d" strokeWidth={2} className={playing ? 'ring' : ''} />}
            </g>
          )
        })}
      </g>

      {/* messages fly over as paper planes to one of the doors */}
      {packets.map((p, i) => {
        const lift = 30 + (i % 3) * 18
        const tx = 368
        const ty = DOORS[p.door]
        const at = (u: number) => {
          const x0 = 150, y0 = 190
          const cx = (x0 + tx) / 2, cy = Math.min(y0, ty) - lift * 2
          const x = (1 - u) ** 2 * x0 + 2 * (1 - u) * u * cx + u * u * tx
          const y = (1 - u) ** 2 * y0 + 2 * (1 - u) * u * cy + u * u * ty
          const dx = 2 * (1 - u) * (cx - x0) + 2 * u * (tx - cx)
          const dy = 2 * (1 - u) * (cy - y0) + 2 * u * (ty - cy)
          return { x, y, a: (Math.atan2(dy, dx) * 180) / Math.PI }
        }
        if (p.ok) {
          const u = Math.min(1, ((t - p.t) / PACKET) * 1.6)
          if (u >= 1) return null
          const { x, y, a } = at(u)
          return (
            <g key={`${p.t}-${i}`} transform={`translate(${x} ${y}) rotate(${a})`}>
              <path d="M-12 -7 L12 0 L-12 7 L-7 0Z" fill="#ffffff" stroke="#1d2433" strokeWidth={1.4} strokeLinejoin="round" />
              <path d="M-7 0 L12 0" stroke="#1d2433" strokeWidth={1} />
            </g>
          )
        }
        // nobody awake behind the door: the plane bounces off and drops with a 502
        const e = (t - p.t) / ERR
        if (e > 1) return null
        const u = Math.min(1, e * 2.2)
        const hit = at(1)
        const fall = Math.max(0, e * 2.2 - 1) / 1.2
        const pos = fall > 0 ? { x: hit.x - fall * 50, y: hit.y + fall * fall * 140, a: -30 - fall * 140 } : at(u)
        return (
          <g key={`${p.t}-${i}`}>
            <g transform={`translate(${pos.x} ${pos.y}) rotate(${pos.a})`}>
              <path d="M-12 -7 L12 0 L-12 7 L-7 0Z" fill="#ff6b5e" stroke="#1d2433" strokeWidth={1.4} strokeLinejoin="round" />
            </g>
            {fall > 0 && p.t === newestErr && (
              <g transform={`translate(${hit.x - 52} ${hit.y - 4})`}>
                <g className="zoom">
                <rect x={-30} y={-12} width={60} height={20} rx={6} fill="#d4452f" />
                <text y={3} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">502</text>
                {!p.counted && (
                  <g transform="translate(0 22)">
                    <rect x={-36} y={-11} width={72} height={18} rx={6} fill="#ffffff" stroke="#1d2433" strokeWidth={1} />
                    <text y={2} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#1d2433">not counted</text>
                  </g>
                )}
                </g>
              </g>
            )}
          </g>
        )
      })}

      {slow && (
        <g transform="translate(320 26)">
          <g className="zoom">
          <rect x={-74} y={-14} width={148} height={26} rx={13} fill="#1d2433" opacity={0.85} />
          <text y={4} textAnchor="middle" fontSize={12} fontWeight={700} fill="#fff">slow motion: waking up</text>
          </g>
        </g>
      )}

      {/* clock and meter */}
      <g transform="translate(18 18)" className="wide-only">
        <g>
        <rect width={176} height={56} rx={12} fill="#ffffff" opacity={0.92} />
        <text x={14} y={24} fontSize={12} fill="#55607a" fontWeight={600}>{dayName(t)}</text>
        <text x={14} y={46} fontSize={20} fontWeight={800} fill="#1d2433" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {clock(t)}
        </text>
        <text x={162} y={24} textAnchor="end" fontSize={11} fill="#55607a" fontWeight={600}>idle GPU, nobody on</text>
        <text x={162} y={46} textAnchor="end" fontSize={20} fontWeight={800} fill={quietDollarsToday > 0 ? '#d4452f' : '#1d2433'}
          style={{ fontVariantNumeric: 'tabular-nums' }}>
          ${quietDollarsToday.toFixed(2)}
        </text>
        </g>
      </g>
    </svg>
  )
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function dayName(t: number) {
  return DAYS[Math.floor(t / 86400) % 7]
}
export function clock(t: number) {
  const s = ((t % 86400) + 86400) % 86400
  const hh = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

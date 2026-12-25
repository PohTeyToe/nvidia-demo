import { useEffect, useMemo, useRef, useState } from 'react'
import { render, type Hpa } from './ccluster'
import { SCENARIOS, noWaitWords, presence, simulate, summarize, traffic, type ScenarioId } from './sim'
import { LINKS, MEASURED, PRICES } from './facts'
import { Scene, clock } from './Scene'
import { DayStrip } from './DayStrip'
import { ValuesPanel } from './ValuesPanel'
import { RealRun } from './RealRun'
import { Method } from './Method'
import { WeekGrid } from './WeekGrid'

const SHOW_DAY = 0 // Monday, the morning after the restart
const NGINX_PODS = 4 // catalogs/cluster_base/ingress_nginx/values.yaml minReplicas
const RESTART_AT = 3 * 3600 // nginx restarted at 3 AM Monday
const DAY = 86400
const NAPS = [
  { s: 120, label: '2 min' },
  { s: 1800, label: '30 min' },
  { s: 7200, label: '2 hours' },
]
const SIZES = [
  { id: 'h100x1', label: '1 × H100', gpus: 1, gpu: 0 },
  { id: 'h100x8', label: '8 × H100', gpus: 8, gpu: 0 },
  { id: 'l40sx1', label: '1 × L40S', gpus: 1, gpu: 1 },
]
const START_HOUR = 6.5
const HOUR_MS = 1500 // one simulated hour per 1.5 s
const SLOW = 45 // simulated seconds per real second around a wake-up

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const money = (n: number) =>
  n >= 10000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n).toLocaleString('en-US')}`

export default function App() {
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const [scenario, setScenario] = useState<ScenarioId>('office')
  const [sleep, setSleep] = useState(true)
  const [restart, setRestart] = useState(true)
  const [nap, setNap] = useState(1800)
  const [size, setSize] = useState(SIZES[0])
  const [own, setOwn] = useState<number[]>([8 * 60 + 50, 9 * 60 + 5, 13 * 60 + 30, 16 * 60 + 10])
  const [custom, setCustom] = useState<Hpa | null>(null)
  // ?at=9.05 opens paused at that hour (for screenshots and links)
  const at = useMemo(() => parseFloat(new URLSearchParams(location.search).get('at') ?? ''), [])
  const still = reduced || !Number.isNaN(at)
  const [playing, setPlaying] = useState(!still)
  const [t, setT] = useState(SHOW_DAY * DAY + (Number.isNaN(at) ? (reduced ? 9.1 : START_HOUR) : at) * 3600)

  const hpa: Hpa = custom ?? (sleep ? { minReplicas: 0, maxReplicas: 3, averageValue: 4, cooldownPeriod: nap } : {})
  const rendered = useMemo(() => render(hpa), [JSON.stringify(hpa)])
  const arrivals = useMemo(() => traffic(scenario, own), [scenario, own])
  const result = useMemo(
    () =>
      simulate({
        rendered,
        arrivals,
        wakeSeconds: MEASURED.wakeSeconds,
        nginxPods: NGINX_PODS,
        nginxRestartAt: restart ? RESTART_AT : null,
        retrySeconds: 20,
        replySeconds: [6, 20],
      }),
    [rendered, arrivals, restart],
  )
  // the same week with no nginx restart, so the hero can show what the restart alone costs
  const calm = useMemo(
    () =>
      restart
        ? simulate({
            rendered,
            arrivals,
            wakeSeconds: MEASURED.wakeSeconds,
            nginxPods: NGINX_PODS,
            nginxRestartAt: null,
            retrySeconds: 20,
            replySeconds: [6, 20],
          })
        : result,
    [rendered, arrivals, restart, result],
  )
  const price = PRICES.gpus[size.gpu].price
  const sum = summarize(result, size.gpus, price)
  // the first message after the 3 AM restart that hit an error: how long until its reply finished
  const firstWait = (r: typeof result) => {
    const x = r.turned.find((w) => w.t >= RESTART_AT)
    return x ? x.servedAt - x.t : null
  }
  const wait = firstWait(result)
  const calmWait = firstWait(calm)
  const noWait = wait === null ? noWaitWords(result) : ''

  const dayStart = SHOW_DAY * DAY
  const dayFrames = useMemo(
    () => result.frames.filter((f) => f.t >= dayStart && f.t < dayStart + DAY),
    [result, dayStart],
  )
  const dayHits = useMemo(() => result.hits.filter((h) => h.t >= dayStart - 1200 && h.t < dayStart + DAY), [result, dayStart])
  const idx = Math.min(dayFrames.length - 1, Math.max(0, Math.floor((t - dayStart) / 30)))
  const frame = dayFrames[idx]
  // reduced motion: hold the picture on the first message the wake trigger missed
  useEffect(() => {
    if (!reduced || !Number.isNaN(at)) return
    const miss = result.hits.find((h) => h.t >= dayStart && !h.ok && !h.counted)
    if (miss) setT(miss.t + 45)
  }, [reduced, at, result, dayStart])
  const quietToday = useMemo(() => {
    let s = 0
    for (let i = 0; i <= idx; i++) if (dayFrames[i].quiet) s += dayFrames[i].copies * 30
    return (s / 3600) * size.gpus * price
  }, [dayFrames, idx, size, price])

  // play the day
  // slow motion while a message bounces or a copy is starting, so the wake-up is visible
  const isSlow = (x: number) => {
    const f = dayFrames[Math.min(dayFrames.length - 1, Math.max(0, Math.floor((x - dayStart) / 30)))]
    if (f && f.copies > 0 && f.ready === 0) return true
    return dayHits.some((h) => !h.ok && h.t > x - 75 && h.t < x + 20)
  }
  const slowRef = useRef(isSlow)
  slowRef.current = isSlow
  const slow = isSlow(t)
  const last = useRef<number | null>(null)
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const step = (now: number) => {
      if (last.current != null) {
        const ms = now - last.current
        setT((x) => {
          const dt = slowRef.current(x) ? (ms / 1000) * SLOW : (ms / HOUR_MS) * 3600
          const n = x + dt
          return n >= dayStart + DAY ? dayStart : n
        })
      }
      last.current = now
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      last.current = null
    }
  }, [playing, dayStart])

  const lastBounce = dayHits.filter((h) => !h.ok && h.t < t - 75 / 2.2 && h.t > t - 75).pop()
  const status = !frame
    ? ''
    : lastBounce && !lastBounce.counted
      ? `Door ${lastBounce.door + 1}: a new counter, so not counted.`
      : lastBounce
        ? 'Counted. KEDA wakes it after the next scrape and poll.'
        : frame.copies === 0
          ? 'Asleep, no GPU held.'
          : frame.ready === 0
            ? 'Waking up.'
            : frame.quiet
              ? 'On, nobody using it.'
              : 'Answering.'

  return (
    <>
      <header className="nav">
        <a className="brand" href="#top" aria-label="Lights Out, home">
          <Logo />
          <span>Lights Out</span>
        </a>
        <nav>
          <a href="#real">Real run</a>
          <a href="#cost">Cost</a>
          <a href="#values">Your values</a>
          <a href="#method">Method</a>
        </nav>
        <a className="cta" href="https://github.com/PohTeyToe/nvidia-demo">Code</a>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <h1>
              After a restart, one message <em>can't wake</em> a sleeping CCluster model.
            </h1>
            <p className="source">
              Each new nginx request counter starts at 1, so the wake check sees no rise.{' '}
              <a href="#real">The real run</a>
            </p>

            <fieldset className="choices">
              <legend>Who uses it?</legend>
              <div className="chips">
                {SCENARIOS.map((s) => (
                  <button key={s.id} type="button" aria-pressed={scenario === s.id} onClick={() => setScenario(s.id)} title={s.question}>
                    {s.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="choices">
              <legend>nginx restarted overnight?</legend>
              <div className="chips">
                <button type="button" aria-pressed={restart} onClick={() => setRestart(true)}>Yes</button>
                <button type="button" aria-pressed={!restart} onClick={() => setRestart(false)}>No</button>
              </div>
            </fieldset>

            <div className="stats" aria-live="polite">
              <div>
                <span className="label">Messages never counted</span>
                <strong className={`big ${sum.uncountedWeek ? 'warn' : ''}`}>{sum.uncountedWeek}</strong>
                <span className="small">this week, of {sum.bouncedWeek} error replies</span>
              </div>
              <div>
                <span className="label">First wake-up's wait</span>
                <strong className={`big ${restart && wait !== null && calmWait !== null && wait > calmWait ? 'warn' : ''}`}>
                  {wait !== null ? mmss(wait) : noWait ? 'none' : '–'}
                </strong>
                <span className="small">
                  {wait === null
                    ? noWait
                    : restart && calmWait !== null
                      ? `to a reply, vs ${mmss(calmWait)} with no restart`
                      : 'to a reply'}
                </span>
              </div>
            </div>
          </div>

          <div className="hero-scene">
            <div className="scene-wrap">
              {frame && (
                <Scene t={t} frame={frame} hits={dayHits} scenario={scenario} quietDollarsToday={quietToday} playing={playing} slow={slow && playing} lit={presence(scenario, t, own)} />
              )}
              <button type="button" className="play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause the day' : 'Play the day'}>
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
            </div>
            <p className="status" aria-live="polite">
              <b>{clock(t)}</b> {status}
              <span className="narrow-only"> Idle GPU today ${quietToday.toFixed(2)}.</span>
            </p>
            <DayStrip
              frames={dayFrames}
              hits={dayHits.filter((h) => h.t >= dayStart)}
              t={t - dayStart}
              own={scenario === 'own'}
              onSeek={(s) => setT(dayStart + s)}
              onAdd={(m) => setOwn((o) => [...o, m].sort((a, b) => a - b))}
              onClear={() => setOwn([])}
            />
          </div>
        </section>

        <RealRun />

        <section className="panel" id="cost">
          <div className="panel-head">
            <h2>What sleeping saves</h2>
            <p>The same week as the picture above. Sleeping gives the GPU back to the cluster; the price is the bounced messages.</p>
          </div>
          <div className="cost">
            <div className="cost-controls">
              <fieldset className="choices">
                <legend>Let it sleep when nobody's around?</legend>
                <div className="chips">
                  <button type="button" aria-pressed={sleep && !custom} onClick={() => { setCustom(null); setSleep(true) }}>Yes</button>
                  <button type="button" aria-pressed={!sleep && !custom} onClick={() => { setCustom(null); setSleep(false) }}>
                    No <small>chart default</small>
                  </button>
                </div>
              </fieldset>
              <fieldset className="choices" disabled={!sleep || !!custom}>
                <legend>Nap after</legend>
                <div className="chips">
                  {NAPS.map((n) => (
                    <button key={n.s} type="button" aria-pressed={!custom && sleep && nap === n.s} disabled={!sleep || !!custom} onClick={() => setNap(n.s)}>
                      {n.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="choices">
                <legend>Model on</legend>
                <div className="chips">
                  {SIZES.map((s) => (
                    <button key={s.id} type="button" aria-pressed={size.id === s.id} onClick={() => setSize(s)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <p className="small">
                Priced at Nebius on-demand rates. Assumes the GPU a sleeping copy gives back stops costing money, which
                takes node autoscaling or a shared pool.
              </p>
              {custom && <p className="small">Using your pasted values. <button type="button" className="link" onClick={() => setCustom(null)}>Back to the buttons</button></p>}
            </div>
            <div>
            <WeekGrid frames={result.frames} hits={result.hits} />
            <div className="stats cost-stats" aria-live="polite">
              <div>
                <span className="label">GPU held a year, nobody on</span>
                <strong className="big">{money(sum.quietDollarsYear)}</strong>
                <span className="small">{size.label}, ${price.toFixed(2)} per GPU-hour</span>
              </div>
              <div>
                <span className="label">All GPU time a year</span>
                <strong className="big">{money(sum.billDollarsYear)}</strong>
                <span className="small">{Math.round(sum.onHoursWeek)} copy-hours a week</span>
              </div>
              <div>
                <span className="label">Error replies a week</span>
                <strong className={`big ${sum.bouncedWeek ? 'warn' : ''}`}>{sum.bouncedWeek}</strong>
                <span className="small">{sum.wakesWeek} wake-ups</span>
              </div>
            </div>
            </div>
          </div>
        </section>

        <ValuesPanel
          onApply={(h) => setCustom(h)}
          applied={!!custom}
          onReset={() => setCustom(null)}
          summary={sum}
          rendered={rendered}
        />

        <Method />
      </main>

      <footer>
        <p>
          Built by Abdallah Safi · <a href="https://github.com/PohTeyToe">github.com/PohTeyToe</a> ·{' '}
          <a href="https://github.com/PohTeyToe/nvidia-demo">code</a>
        </p>
        <p className="small">
          An independent job-application demo. Not made or endorsed by NVIDIA. CCluster is NVIDIA's Apache-2.0
          project; its rules are read from <a href={LINKS.scaledObject}>its source</a>. The traffic is made up.
        </p>
      </footer>
    </>
  )
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="5" width="24" height="18" rx="5" fill="#1d2433" />
      <circle cx="10" cy="14" r="4.5" fill="#9fe870" />
      <path d="M18 10 a5 5 0 1 0 4 7 a4 4 0 1 1 -4 -7z" fill="#ffd34d" />
    </svg>
  )
}
const PlayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2 L14 8 L4 14Z" fill="currentColor" /></svg>
)
const PauseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" fill="currentColor" /><rect x="9.5" y="2" width="3.5" height="12" fill="currentColor" /></svg>
)

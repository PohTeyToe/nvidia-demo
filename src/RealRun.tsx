import { useEffect, useRef, useState } from 'react'
import { LINKS, MEASURED, REPO_URL, RUN_LOG } from './facts'

// Knock on nginx's doors yourself. Same rules as the cluster we ran: each nginx pod keeps
// its own request counter and a new counter starts at 1. Prometheus scrapes every 30 s, and
// rate() needs a rise between two scraped values. KEDA checks every 30 s on its own clock.
// The clock runs 20 times faster than real time.
const DOORS = 4
const SPEED = 20
const SCRAPE_OFFSET = 15
type Model = 'asleep' | 'seen' | 'waking' | 'awake'

interface Line {
  s: number
  text: string
  tone: 'bad' | 'good' | 'plain'
}

type Code = 502 | 200
const key = (d: number, c: Code) => `${d}|${c}`
const COOLDOWN = 120 // the cooldownPeriod our cluster run used

interface Lab {
  live: Map<string, number>
  scraped: Map<string, number>
  risenAt: number | null
  activeAt: number
  scrapes: number
  polls: number
  wakeAt: number | null
  model: Model
}
const fresh = (): Lab => ({
  live: new Map(),
  scraped: new Map(),
  risenAt: null,
  activeAt: 0,
  scrapes: 0,
  polls: 0,
  wakeAt: null,
  model: 'asleep',
})

export function RealRun() {
  const lab = useRef<Lab>(fresh())
  const [, redraw] = useState(0)
  const [log, setLog] = useState<Line[]>([])
  const [clock, setClock] = useState(0)
  const [flash, setFlash] = useState<{ door: number; ok: boolean; counted: boolean } | null>(null)
  const started = useRef<number | null>(null) // the clock starts with the first message

  const now = () => {
    if (started.current == null) started.current = performance.now()
    return Math.round(((performance.now() - started.current) / 1000) * SPEED)
  }
  const add = (s: number, text: string, tone: Line['tone']) => setLog((l) => [...l.slice(-7), { s, text, tone }])

  useEffect(() => {
    const id = setInterval(() => {
      if (started.current == null) return
      const t = now()
      setClock(t)
      const L = lab.current
      // Prometheus scrape
      const k = t >= SCRAPE_OFFSET ? Math.floor((t - SCRAPE_OFFSET) / 30) + 1 : 0
      if (k > L.scrapes) {
        L.scrapes = k
        for (const [kk, v] of L.live) {
          const was = L.scraped.get(kk)
          if (v === was) continue
          const [d, code] = kk.split('|')
          const name = `door ${Number(d) + 1}'s ${code} counter`
          if (was === undefined) add(t, `Prometheus scrape: ${name} first shows up at ${v}. One value, no rise.`, 'bad')
          else {
            add(t, `Prometheus scrape: ${name} went from ${was} to ${v}. rate() is above 0.`, 'plain')
            L.risenAt = t
            if (L.model === 'asleep') L.model = 'seen'
          }
          L.scraped.set(kk, v)
        }
      }
      // KEDA poll
      const p = Math.floor(t / 30)
      if (p > L.polls) {
        L.polls = p
        // rate()[5m] keeps a rise while the sample before it is still in the window
        const active = L.risenAt !== null && t - L.risenAt < 300 - 30
        if (active) L.activeAt = t
        if (L.model === 'seen' && active) {
          add(t, 'KEDA check: active. Scale 0 to 1. The model starts loading.', 'plain')
          L.model = 'waking'
          L.wakeAt = t + MEASURED.wakeSeconds
        } else if (L.model === 'awake' && !active && t - L.activeAt >= COOLDOWN) {
          add(t, `KEDA check: the trigger is inactive and more than ${COOLDOWN} s have passed since KEDA last saw activity. Scale 1 to 0. Asleep again.`, 'plain')
          L.model = 'asleep'
        }
      }
      if (L.model === 'waking' && L.wakeAt !== null && t >= L.wakeAt) {
        add(t, `Pod Ready ${MEASURED.wakeSeconds} s later (the median we measured). Try a door again.`, 'good')
        L.model = 'awake'
      }
      redraw((n) => n + 1)
    }, 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const send = (door: number) => {
    const t = now()
    const L = lab.current
    const ok = L.model === 'awake'
    const kk = key(door, ok ? 200 : 502)
    const before = L.live.get(kk)
    L.live.set(kk, (before ?? 0) + 1)
    const counted = L.scraped.has(kk)
    setFlash({ door, ok, counted })
    const code = ok ? '200. The model answers.' : '502.'
    if (before === undefined) add(t, `Door ${door + 1}: ${code} A new ${ok ? 200 : 502} counter, starting at 1.`, ok ? 'good' : 'bad')
    else
      add(
        t,
        `Door ${door + 1}: ${code} Counter ${before} to ${before + 1}.${counted ? ' The next scrape will see the rise.' : ' Prometheus has not scraped it yet, so no rise.'}`,
        ok ? 'good' : counted ? 'plain' : 'bad',
      )
    redraw((n) => n + 1)
  }

  const restart = () => {
    lab.current = fresh()
    setFlash(null)
    setLog([])
    started.current = null
    setClock(0)
  }

  const model = lab.current.model
  const counter = (d: number, c: Code) => {
    const v = lab.current.live.get(key(d, c))
    if (v === undefined) return null
    const seen = lab.current.scraped.get(key(d, c))
    return `${c}s: ${v}${seen === undefined ? ', not scraped' : seen === v ? '' : `, scraped ${seen}`}`
  }

  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  return (
    <section className="panel" id="real">
      <div className="panel-head">
        <h2>Knock on the doors yourself</h2>
        <p>
          nginx has just restarted and the model is asleep. Pick a door to send a message through. These are the rules
          the real run showed, with its timings and its 2-minute cooldown, at 20× speed.
        </p>
      </div>
      <div className="lab">
        <div className="lab-stage">
          <div className="lab-top">
            <span className="small">clock {mm(clock)}</span>
            <span className={`pill ${model}`}>
              {model === 'asleep' ? 'model asleep' : model === 'seen' ? 'waiting for KEDA' : model === 'waking' ? 'loading the model' : 'model awake'}
            </span>
          </div>
          <div className="doors">
            {Array.from({ length: DOORS }, (_, d) => (
              <button
                key={d}
                type="button"
                className={`door ${flash?.door === d ? (flash.ok ? 'ok' : flash.counted ? 'counted' : 'missed') : ''}`}
                onClick={() => send(d)}
                aria-label={`Send a message through nginx door ${d + 1}. ${counter(d, 502) ?? 'No 502 counter'}. ${counter(d, 200) ?? 'No 200 counter'}.`}
              >
                <span className="door-name">door {d + 1}</span>
                <span className="door-art" aria-hidden="true" />
                <span className="door-count">{counter(d, 502) ?? 'no counter'}</span>
                {counter(d, 200) && <span className="door-seen">{counter(d, 200)}</span>}
              </button>
            ))}
          </div>
          <div className="btns">
            <button type="button" onClick={() => send(Math.floor(Math.random() * DOORS))}>Send through a random door</button>
            <button type="button" onClick={restart}>Start over</button>
          </div>
        </div>
        <ol className="lab-log" aria-live="polite">
          {log.length === 0 && <li className="plain">Nothing sent yet.</li>}
          {log.map((l, i) => (
            <li key={i} className={l.tone}>
              <b>{mm(l.s)}</b> {l.text}
            </li>
          ))}
        </ol>
      </div>

      <h3 className="run-h">What the real cluster logged</h3>
      <p className="small run-sub">
        One message through a fresh nginx pod woke the model in {MEASURED.singleWoke} of {MEASURED.singleRuns} runs.
        In runs 2 and 3 the second message happened to land on the same pod, and that woke it. Setup: {MEASURED.setup}.
        Wake trigger as rendered from <a href={LINKS.scaledObject}>scaled-object.yaml</a>.{' '}
        <a href={`${REPO_URL}/blob/main/evidence/RESULTS.md`}>All logs</a> ·{' '}
        <a href="https://github.com/NVIDIA/ccluster/issues/401">Filed as CCluster issue #401</a>
      </p>
      <ol className="run-log">
        {RUN_LOG.map((r, i) => (
          <li key={i} className={r.bad ? 'bad' : r.good ? 'good' : ''}>
            <span className="t">{r.at}</span>
            <span>{r.what}</span>
          </li>
        ))}
      </ol>

      <h3 className="run-h">A fix we tested</h3>
      <p className="small run-sub">
        A candidate, not a general fix: also count a counter that exists now but did not 5 minutes ago. Against
        Prometheus 3.4.1 and a stub exporter, after each first request the chart's query stayed 0 and this one read 1
        for about 5 minutes (<a href={`${REPO_URL}/blob/main/evidence/query-test/run.log`}>log</a>). It assumes nginx is
        scraped without gaps. A scrape gap or Prometheus losing its history can wake a sleeping model by mistake, a
        counter that goes stale before KEDA checks is still missed, and it can't recover a request hidden between two
        scrapes.
      </p>
      <pre className="yaml">{FIX}</pre>
    </section>
  )
}

const FIX = `clamp_max(
  (sum(rate(nginx_ingress_controller_requests{...}[5m])) or on() vector(0))
  + (count(nginx_ingress_controller_requests{...}
       unless nginx_ingress_controller_requests{...} offset 5m) or on() vector(0)),
  1
)`

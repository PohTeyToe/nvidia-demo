import { useEffect, useRef, useState } from 'react'
import { LINKS, MEASURED, REPO_URL, RUN_LOG } from './facts'

// Knock on nginx's doors yourself. Same rules as the cluster we ran: each nginx pod keeps
// its own request counter, a new counter starts at 1, and KEDA wakes the model only when
// rate(counter[5m]) is above 0. Clock runs 20 times faster than real time.
const DOORS = 4
const SPEED = 20
type Model = 'asleep' | 'seen' | 'waking' | 'awake'

interface Line {
  s: number
  text: string
  tone: 'bad' | 'good' | 'plain'
}

export function RealRun() {
  const [counts, setCounts] = useState<(number | null)[]>(Array(DOORS).fill(null))
  const [model, setModel] = useState<Model>('asleep')
  const [log, setLog] = useState<Line[]>([])
  const [clock, setClock] = useState(0)
  const [flash, setFlash] = useState<{ door: number; ok: boolean; counted: boolean } | null>(null)
  const timers = useRef<number[]>([])
  const started = useRef<number | null>(null) // the clock starts with the first message

  useEffect(() => {
    const id = setInterval(() => {
      if (started.current != null) setClock(((performance.now() - started.current) / 1000) * SPEED)
    }, 250)
    return () => {
      clearInterval(id)
      timers.current.forEach(clearTimeout)
    }
  }, [])

  const now = () => {
    if (started.current == null) started.current = performance.now()
    return Math.round(((performance.now() - started.current) / 1000) * SPEED)
  }
  const add = (text: string, tone: Line['tone']) => setLog((l) => [...l.slice(-7), { s: now(), text, tone }])
  const later = (simSeconds: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, (simSeconds / SPEED) * 1000))
  }

  const send = (door: number) => {
    now()
    if (model === 'awake') {
      setFlash({ door, ok: true, counted: true })
      add(`Door ${door + 1}: 200. The model answers.`, 'good')
      return
    }
    const before = counts[door]
    const next = [...counts]
    next[door] = (before ?? 0) + 1
    setCounts(next)
    const counted = before !== null
    setFlash({ door, ok: false, counted })
    if (!counted) {
      add(`Door ${door + 1}: 502. Its counter is new and starts at 1. rate() sees no rise, so KEDA sees nothing.`, 'bad')
      return
    }
    add(`Door ${door + 1}: 502. Counter ${before} to ${before + 1}. rate() is above 0.`, 'plain')
    if (model !== 'asleep') return
    setModel('seen')
    const poll = 30 - (now() % 30)
    later(poll, () => {
      add('KEDA check: active. Scale 0 to 1. The model starts loading.', 'plain')
      setModel('waking')
      later(MEASURED.wakeSeconds, () => {
        add(`Pod Ready ${MEASURED.wakeSeconds} s later (the median we measured). Try a door again.`, 'good')
        setModel('awake')
      })
    })
  }

  const restart = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setCounts(Array(DOORS).fill(null))
    setModel('asleep')
    setFlash(null)
    setLog([])
    started.current = null
    setClock(0)
  }

  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  return (
    <section className="panel" id="real">
      <div className="panel-head">
        <h2>Knock on the doors yourself</h2>
        <p>
          nginx has just restarted and the model is asleep. Pick a door to send a message through. These are the rules
          the real run showed, with its timings, at 20× speed.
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
            {counts.map((c, d) => (
              <button
                key={d}
                type="button"
                className={`door ${flash?.door === d ? (flash.ok ? 'ok' : flash.counted ? 'counted' : 'missed') : ''}`}
                onClick={() => send(d)}
                aria-label={`Send a message through nginx door ${d + 1}. Its counter is ${c ?? 'not there yet'}.`}
              >
                <span className="door-name">door {d + 1}</span>
                <span className="door-art" aria-hidden="true" />
                <span className="door-count">{c === null ? 'no counter' : `counter ${c}`}</span>
              </button>
            ))}
          </div>
          <div className="btns">
            <button type="button" onClick={() => send(Math.floor(Math.random() * DOORS))}>Send through a random door</button>
            <button type="button" onClick={restart}>Restart nginx</button>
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
        <a href={`${REPO_URL}/blob/main/evidence/RESULTS.md`}>All logs</a>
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
        Count a counter that is new in the last 5 minutes as activity. Against Prometheus 3.4.1 and a stub exporter,
        after each first request the chart's query stayed 0 and this one read 1 for 5 minutes (
        <a href={`${REPO_URL}/blob/main/evidence/query-test/run.log`}>log</a>). If Prometheus restarts without its data,
        every counter looks new for 5 minutes, so each sleeping model wakes once.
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

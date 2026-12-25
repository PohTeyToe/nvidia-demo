// A week of one CCluster inference deployment, stepped every 5 seconds.
// Real: the scaling rules (ccluster.ts, KEDA polling, the 5-minute nginx rate window,
// Kubernetes HPA defaults) and the wake time measured on a real cluster (facts.ts).
// Made up: the traffic. Each scenario is seeded so the numbers do not jump around.
import { POLLING_INTERVAL, RATE_WINDOW, type Rendered } from './ccluster'

export const DT = 5
const DAY = 86400
const HPA_SYNC = 15 // kube-controller-manager --horizontal-pod-autoscaler-sync-period default
const HPA_DOWN_WINDOW = 300 // HPA scaleDown stabilizationWindowSeconds default
const SCRAPE = 30 // kube-prometheus-stack's default scrape interval
const SCRAPE_OFFSET = 15 // Prometheus scrapes and KEDA polls run on their own clocks
// rate(x[5m]) sees a rise while both samples around it are in the window: the lower one
// leaves one scrape interval before the 5 minutes after the scrape that saw the rise.
const VISIBLE = RATE_WINDOW - SCRAPE

export type ScenarioId = 'office' | 'evening' | 'global' | 'own'

export interface Scenario {
  id: ScenarioId
  label: string
  question: string
}

export const SCENARIOS: Scenario[] = [
  { id: 'office', label: 'Office hours', question: 'A help-desk bot, busy 9 to 5 on weekdays' },
  { id: 'evening', label: 'Evenings', question: 'A side project people use after dinner' },
  { id: 'global', label: 'All day', question: 'An app used around the world, never quiet' },
  { id: 'own', label: 'Your day', question: 'Tap the clock to add your own messages' },
]

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Messages per hour at hour-of-day h (fractional) on day d (0 = Monday). */
function rateFor(id: ScenarioId, d: number, h: number): number {
  const weekend = d >= 5
  if (id === 'office') {
    if (weekend) return h > 10 && h < 12 ? 1.5 : 0
    if (h < 9 || h >= 17.5) return 0
    if (h >= 12 && h < 13) return 8 // lunch dip
    return 26
  }
  if (id === 'evening') {
    if (h >= 19 && h < 23.5) return weekend ? 22 : 14
    if (weekend && h >= 13 && h < 16) return 6
    return 0
  }
  // global: a wave that never reaches zero
  return 40 + 30 * Math.sin(((h - 9) / 24) * 2 * Math.PI)
}

/** Share of people around (0..1) at time t, for lighting the windows in the scene. */
export function presence(id: ScenarioId, t: number, ownMinutes: number[]): number {
  const d = Math.floor(t / DAY) % 7
  const h = ((t % DAY) + DAY) % DAY / 3600
  if (id === 'own') return ownMinutes.some((m) => Math.abs(m / 60 - h) < 0.5) ? 0.6 : 0
  const peak = id === 'office' ? 26 : id === 'evening' ? 22 : 70
  return Math.min(1, rateFor(id, d, h) / peak)
}

/** Arrival times in seconds from Monday 00:00, for days -1 (warm-up Sunday) to 6. */
export function traffic(id: ScenarioId, ownMinutes: number[]): number[] {
  const out: number[] = []
  if (id === 'own') {
    for (let d = -1; d < 7; d++) for (const m of ownMinutes) out.push(d * DAY + m * 60)
    return out.sort((a, b) => a - b)
  }
  const r = rng(id === 'office' ? 11 : id === 'evening' ? 23 : 37)
  for (let d = -1; d < 7; d++) {
    const dow = (d + 7) % 7
    for (let t = 0; t < DAY; t += 60) {
      const p = rateFor(id, dow, t / 3600) / 60 // per minute
      // Poisson thinning, at most 3 per minute is plenty here
      let k = 0
      let u = r()
      let cum = Math.exp(-p)
      let term = cum
      while (u > cum && k < 3) {
        k++
        term *= p / k
        cum += term
      }
      for (let i = 0; i < k; i++) out.push(d * DAY + t + Math.floor(r() * 60))
    }
  }
  return out.sort((a, b) => a - b)
}

export interface SimInput {
  rendered: Rendered
  nginxPods: number // ingress-nginx controller pods; requests are spread across them
  nginxRestartAt: number | null // seconds since Monday 00:00 when every nginx pod restarted
  arrivals: number[]
  wakeSeconds: number
  retrySeconds: number
  replySeconds: [number, number]
}

export interface Frame {
  t: number // seconds since Monday 00:00
  copies: number // pods that exist (starting or ready), each holding its GPUs
  ready: number
  inflight: number
  quiet: boolean // no message in the last 5 minutes and none in flight
}

export interface Turned {
  t: number // first attempt
  servedAt: number
}

export interface Hit {
  t: number
  ok: boolean // false: nginx had no ready copy and answered 502
  door: number // which nginx pod took it
  counted: boolean // false: its counter had no scraped value yet, so rate() never sees this request
}

export interface SimResult {
  hits: Hit[]
  frames: Frame[] // every 30 s across the measured week
  onSeconds: number // copy-seconds with a GPU held
  quietSeconds: number // copy-seconds with no message in the last 5 minutes and none in flight
  served: number
  turned: Turned[] // in the order they first wrote
  wakes: number
  uncounted: number // failed requests the wake trigger never saw
}

interface Pod {
  readyAt: number
  load: number
}

export function simulate(inp: SimInput): SimResult {
  const { rendered: r, arrivals, wakeSeconds, retrySeconds, replySeconds, nginxPods, nginxRestartAt } = inp
  const start = -DAY
  const end = 7 * DAY
  const minCount = r.minReplicaCount
  const maxCount = r.maxReplicaCount // 0 is accepted by the chart and means it never runs
  const pods: Pod[] = []
  for (let i = 0; i < minCount; i++) pods.push({ readyAt: start, load: 0 })
  let lastIncrease = -Infinity // last scrape that saw a counter go up: what rate() can see
  let lastMsg = -Infinity // last request of any kind, for "nobody using it"
  // nginx_ingress_controller_requests is a counter per nginx pod and status code, scraped
  // every 30 s. rate() needs two scraped samples with a rise between them, so a counter's
  // first scraped value (1, or 2 if two requests beat the scrape) is never an increase.
  // Without a restart the pods have long since made both counters.
  const live = new Map<string, number>()
  const scraped = new Map<string, number>()
  for (let d = 0; d < nginxPods; d++)
    for (const ok of [true, false]) {
      live.set(`${d}|${ok}`, 1)
      scraped.set(`${d}|${ok}`, 1)
    }
  let restarted = false
  const lb = rng(7)
  let lastActive = start // initialCooldownPeriod: no scale-down in the first cooldown
  const recs: { t: number; n: number }[] = []
  const running: { end: number; pod: Pod }[] = []
  const waiting: { first: number; next: number }[] = []
  const r2 = rng(99)
  let ai = 0
  const res: SimResult = { hits: [], frames: [], onSeconds: 0, quietSeconds: 0, served: 0, turned: [], wakes: 0, uncounted: 0 }
  const nginx = (now: number, ok: boolean) => {
    const door = Math.floor(lb() * nginxPods)
    const key = `${door}|${ok}`
    const counted = scraped.has(key)
    live.set(key, (live.get(key) ?? 0) + 1)
    lastMsg = now
    if (now >= 0) {
      res.hits.push({ t: now, ok, door, counted })
      if (!ok && !counted) res.uncounted++
    }
  }

  const serve = (now: number, first: number) => {
    const ready = pods.filter((p) => p.readyAt <= now)
    if (ready.length === 0) {
      nginx(now, false)
      return false
    }
    const pod = ready.reduce((a, b) => (b.load < a.load ? b : a))
    pod.load++
    const dur = replySeconds[0] + r2() * (replySeconds[1] - replySeconds[0])
    running.push({ end: now + dur, pod })
    nginx(now, true)
    if (now >= 0) {
      res.served++
      if (now > first) res.turned.push({ t: first, servedAt: now + dur })
    }
    return true
  }

  for (let now = start; now < end; now += DT) {
    if (!restarted && nginxRestartAt != null && now >= nginxRestartAt) {
      live.clear()
      scraped.clear()
      restarted = true
    }
    // Prometheus scrape: an increase needs a value scraped earlier
    if (Math.round(now - start) % SCRAPE === SCRAPE_OFFSET) {
      for (const [k, v] of live) {
        const prev = scraped.get(k)
        if (prev !== undefined && v > prev) lastIncrease = now
        scraped.set(k, v)
      }
    }
    // replies that finished
    for (let i = running.length - 1; i >= 0; i--)
      if (running[i].end <= now) {
        running[i].pod.load--
        running.splice(i, 1)
      }
    // people retrying after an error
    for (let i = waiting.length - 1; i >= 0; i--) {
      const w = waiting[i]
      if (w.next > now) continue
      if (serve(now, w.first)) waiting.splice(i, 1)
      else w.next = now + retrySeconds
    }
    // new messages
    while (ai < arrivals.length && arrivals[ai] < now + DT) {
      const t = arrivals[ai++]
      if (t < start) continue
      if (!serve(now, now)) waiting.push({ first: now, next: now + retrySeconds })
    }
    const inflight = running.length
    // KEDA: poll every 30 s
    if (Math.round(now - start) % POLLING_INTERVAL === 0) {
      const active = inflight > 0 || now - lastIncrease < VISIBLE
      if (active) lastActive = now
      if (pods.length === 0 && active && maxCount > 0) {
        pods.push({ readyAt: now + wakeSeconds, load: 0 })
        if (now >= 0) res.wakes++
      } else if (pods.length > 0 && !active && minCount === 0 && now - lastActive >= r.cooldownPeriod) {
        pods.length = 0
        recs.length = 0
      }
    }
    // HPA: 1..N while awake
    if (pods.length > 0 && Math.round(now - start) % HPA_SYNC === 0) {
      const rateActive = now - lastIncrease < VISIBLE ? 1 : 0
      const want = Math.min(maxCount, Math.max(1, minCount, Math.ceil(inflight / r.threshold), rateActive))
      recs.push({ t: now, n: want })
      while (recs.length && recs[0].t < now - HPA_DOWN_WINDOW) recs.shift()
      const target = Math.max(...recs.map((x) => x.n))
      while (pods.length < target) pods.push({ readyAt: now + wakeSeconds, load: 0 })
      while (pods.length > target) {
        const idle = pods.findIndex((p) => p.load === 0)
        pods.splice(idle >= 0 ? idle : pods.length - 1, 1)
      }
    }
    if (now >= 0) {
      const ready = pods.filter((p) => p.readyAt <= now)
      res.onSeconds += pods.length * DT
      const quiet = inflight === 0 && now - lastMsg >= RATE_WINDOW
      if (quiet) res.quietSeconds += pods.length * DT
      if (Math.round(now) % 30 === 0)
        res.frames.push({ t: now, copies: pods.length, ready: ready.length, inflight, quiet })
    }
  }
  res.turned.sort((a, b) => a.t - b.t) // they were added in the order they were served
  return res
}

export interface Summary {
  quietHoursWeek: number
  onHoursWeek: number
  quietDollarsYear: number
  billDollarsYear: number
  turnedWeek: number
  servedWeek: number
  wakesWeek: number
  uncountedWeek: number
  bouncedWeek: number
}

export function summarize(res: SimResult, gpus: number, pricePerGpuHour: number): Summary {
  const quiet = res.quietSeconds / 3600
  return {
    quietHoursWeek: quiet,
    onHoursWeek: res.onSeconds / 3600,
    quietDollarsYear: quiet * gpus * pricePerGpuHour * 52,
    billDollarsYear: (res.onSeconds / 3600) * gpus * pricePerGpuHour * 52,
    turnedWeek: res.turned.length,
    servedWeek: res.served,
    wakesWeek: res.wakes,
    uncountedWeek: res.uncounted,
    bouncedWeek: res.hits.filter((h) => !h.ok).length,
  }
}

/** Why no wait is shown. Empty when the model slept and people wrote: then there is no short true reason. */
export function noWaitWords(res: SimResult): string {
  if (res.frames.every((f) => f.copies > 0)) return 'it never slept'
  return res.hits.length === 0 ? 'nobody wrote' : ''
}

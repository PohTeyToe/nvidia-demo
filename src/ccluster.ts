// CCluster's inference_deployment autoscaling rules, ported from NVIDIA/ccluster.
// Sources (commit pinned in SOURCES below):
//   catalogs/deployments/scaling.go                       HPA defaults and Validate()
//   catalogs/deployments/inference_deployment/values.yaml chart defaults
//   catalogs/deployments/inference_deployment/templates/scaled-object.yaml  rendering
import { parse } from 'yaml'

export const COMMIT = 'cdcaccc8bc5a256d89536fa81e9965c938a02bc1'
export const REPO = 'https://github.com/NVIDIA/ccluster'
export const src = (path: string, line?: string) =>
  `${REPO}/blob/${COMMIT}/${path}${line ? `#${line}` : ''}`

export const MAX_AVERAGE_VALUE = 2 ** 53 // scaling.go MaxAverageValue = 1 << 53
export const DEFAULT_COOLDOWN = 1800 // values.yaml hpa.cooldownPeriod
export const POLLING_INTERVAL = 30 // scaled-object.yaml pollingInterval
export const RATE_WINDOW = 300 // scaled-object.yaml rate(...[5m])

export interface Hpa {
  minReplicas?: number
  maxReplicas?: number
  averageValue?: number
  cooldownPeriod?: number
}

/** What the chart actually renders into the KEDA ScaledObject. */
export interface Rendered {
  minReplicaCount: number
  maxReplicaCount: number
  threshold: number
  cooldownPeriod: number
  initialCooldownPeriod: number
  pollingInterval: number
  notes: string[]
}

/** scaling.go HPA.Validate(), messages copied word for word. */
export function validate(h: Hpa): string[] {
  const min = h.minReplicas ?? 1
  const max = h.maxReplicas ?? 1
  const errs: string[] = []
  if (min < 0) errs.push(`invalid value: hpa.minReplicas ${min} is negative`)
  if (max < min) errs.push(`invalid value: hpa.maxReplicas ${max} is below hpa.minReplicas ${min}`)
  if (h.averageValue !== undefined && (h.averageValue < 1 || h.averageValue > MAX_AVERAGE_VALUE))
    errs.push(`invalid value: hpa.averageValue ${h.averageValue} is outside 1-${MAX_AVERAGE_VALUE}`)
  if (h.cooldownPeriod !== undefined && h.cooldownPeriod < 0)
    errs.push(`invalid value: hpa.cooldownPeriod ${h.cooldownPeriod} is negative`)
  return errs
}

/** scaled-object.yaml: `cooldownPeriod | default 1800`, averageValue clamped to 1..2^53. */
export function render(h: Hpa): Rendered {
  const notes: string[] = []
  let cooldown = h.cooldownPeriod ?? DEFAULT_COOLDOWN
  if (cooldown === 0) {
    cooldown = DEFAULT_COOLDOWN
    notes.push('cooldownPeriod 0 renders as 1800, because Helm\'s default treats 0 as empty.')
  }
  let threshold = h.averageValue ?? MAX_AVERAGE_VALUE
  if (threshold < 1 || threshold > MAX_AVERAGE_VALUE) threshold = MAX_AVERAGE_VALUE
  if (threshold === MAX_AVERAGE_VALUE) notes.push('averageValue 2^53 means "never add a second copy".')
  const min = h.minReplicas ?? 1
  const max = h.maxReplicas ?? 1
  if (min === max && max > 0) notes.push('minReplicas equals maxReplicas, so the replica count never changes.')
  if (min === 0) notes.push('minReplicas 0 lets the model sleep. Waking needs nginx request metrics in Prometheus.')
  return {
    minReplicaCount: min,
    maxReplicaCount: max,
    threshold,
    cooldownPeriod: cooldown,
    initialCooldownPeriod: cooldown,
    pollingInterval: POLLING_INTERVAL,
    notes,
  }
}

const PROM = 'http://prometheus-op-kube-prometh-prometheus.prometheus.svc.cluster.local:9090'

/** The whole ScaledObject scaled-object.yaml renders, for a model named like the quickstart's. */
export function renderYaml(name: string, r: Rendered, port = 8080): string {
  return `apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: "${name}-scaledobject"
  namespace: ${name}
  labels:
    app: "${name}"
spec:
  scaleTargetRef:
    apiVersion: argoproj.io/v1alpha1
    kind: Rollout
    name: "${name}"
  minReplicaCount: ${r.minReplicaCount}
  maxReplicaCount: ${r.maxReplicaCount}
  initialCooldownPeriod: ${r.initialCooldownPeriod}
  cooldownPeriod: ${r.cooldownPeriod}
  pollingInterval: ${r.pollingInterval}
  triggers:
  - type: prometheus
    metadata:
      serverAddress: '${PROM}'
      metricName: "${name}-envoy-rq-active"
      threshold: "${r.threshold}"
      query: >-
        sum(
          max by (pod) (
            envoy_http_downstream_rq_active{
              namespace="${name}",
              deployment_id="${name}",
              http_conn_manager_prefix="inbound_0.0.0.0_${port}"
            }
          )
        ) or on() vector(0)
  - type: prometheus
    metadata:
      serverAddress: '${PROM}'
      metricName: "${name}-istio-rps"
      threshold: "1"
      activationThreshold: "0"
      query: >-
        clamp_max(
          sum(
            rate(
              nginx_ingress_controller_requests{
                exported_namespace="${name}",
                ingress="${name}",
              }[5m]
            )
          ),
          1
        ) or on() vector(0)`
}

export interface ParseResult {
  hpa: Hpa | null
  errors: string[]
}

const KEYS = ['minReplicas', 'maxReplicas', 'averageValue', 'cooldownPeriod'] as const

/** Accepts a values.yaml snippet with or without the `hpa:` key. */
export function parseValues(text: string): ParseResult {
  let doc: unknown
  try {
    doc = parse(text, { intAsBigInt: true })
  } catch (e) {
    return { hpa: null, errors: [`YAML: ${(e as Error).message.split('\n')[0]}`] }
  }
  if (doc == null) return { hpa: {}, errors: [] }
  if (typeof doc !== 'object' || Array.isArray(doc))
    return { hpa: null, errors: ['Expected keys like `hpa:` then `minReplicas: 0`.'] }
  const obj = doc as Record<string, unknown>
  const raw = (obj.hpa ?? obj) as Record<string, unknown>
  if (typeof raw !== 'object' || raw === null)
    return { hpa: null, errors: ['`hpa:` should hold minReplicas, maxReplicas, averageValue, cooldownPeriod.'] }
  const hpa: Hpa = {}
  const errors: string[] = []
  for (const [k, v] of Object.entries(raw)) {
    if (!(KEYS as readonly string[]).includes(k)) {
      errors.push(`hpa.${k} is not a field of the chart's hpa block.`)
      continue
    }
    if (typeof v !== 'bigint') {
      errors.push(`hpa.${k} must be a whole number.`)
      continue
    }
    // The Go fields are int32 (replicas) and int64 (averageValue, cooldownPeriod).
    const bits = k === 'minReplicas' || k === 'maxReplicas' ? 32 : 64
    if (v < -(1n << BigInt(bits - 1)) || v >= 1n << BigInt(bits - 1)) {
      errors.push(`hpa.${k} ${v} does not fit the chart's int${bits} field.`)
      continue
    }
    if (k === 'cooldownPeriod' && v >= 1n << 31n) {
      errors.push("CCluster accepts this int64, but KEDA's cooldown fields require int32. Use a value from 0 to 2147483647.")
      continue
    }
    if (k === 'averageValue' && v > BigInt(MAX_AVERAGE_VALUE)) {
      // checked here so a value past 2^53 is reported exactly, not rounded
      errors.push(`invalid value: hpa.averageValue ${v} is outside 1-${MAX_AVERAGE_VALUE}`)
      continue
    }
    hpa[k as (typeof KEYS)[number]] = Number(v)
  }
  return { hpa, errors }
}

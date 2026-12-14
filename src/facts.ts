// Every number on the page that is not computed live comes from here, with its source.
import { src } from './ccluster'

export const PRICES = {
  source: 'https://nebius.com/prices',
  checked: '2026-12-14',
  note: 'Nebius on-demand, per GPU-hour, before tax. Nebius is one of the clouds CCluster names.',
  gpus: [
    { id: 'h100', label: 'H100', price: 4.5 },
    { id: 'l40s', label: 'L40S', price: 1.55, from: true },
  ],
}

// Measured on a real kind cluster running CCluster's quickstart model (see EVIDENCE.md).
// PENDING: final values from the run.
export const MEASURED = {
  wakeSeconds: 60 as number,
  zeroStatus: 502 as number,
  scaleDownSeconds: null as number | null,
  runs: 0,
  date: '',
  setup: 'kind cluster, CCluster operators and catalog at cdcaccc, quickstart model Qwen2.5-0.5B on llama.cpp (CPU)',
}

export const LINKS = {
  scaledObject: src('catalogs/deployments/inference_deployment/templates/scaled-object.yaml'),
  values: src('catalogs/deployments/inference_deployment/values.yaml'),
  scaling: src('catalogs/deployments/scaling.go'),
  nginxValues: src('catalogs/cluster_base/ingress_nginx/values.yaml'),
  readme: src('README.md'),
  quickstart: src('examples/quickstart/README.md'),
  hpaDefaults: 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/#default-behavior',
}

// The real run, from logs/markers.log and requests.tsv (EVIDENCE.md). PENDING: final values.
export const RUN_LOG: { at: string; what: string; bad?: boolean; good?: boolean }[] = [
  { at: '08:33:31', what: 'All 4 ingress-nginx pods restarted. Model at 0 replicas.' },
  { at: '08:34:33', what: 'Message 1: 502 from nginx pod fg759. Its 502 counter appears at 1.', bad: true },
  { at: '08:40:37', what: '6 minutes later, still 0 replicas. Message 2: 502 from pod p8zft, a new counter at 1.', bad: true },
  { at: '08:46:41', what: '6 more minutes, still 0 replicas.', bad: true },
  { at: '08:47:40', what: 'Message 3 sent straight to pod fg759: its counter goes from 1 to 2.' },
  { at: '08:53:44', what: 'Rollout scaled 0 to 1.', good: true },
]

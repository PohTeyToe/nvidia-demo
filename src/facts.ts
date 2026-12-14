// Every number on the page that is not computed live comes from here, with its source.
import { src } from './ccluster'

export const REPO_URL = 'https://github.com/PohTeyToe/nvidia-demo'
export const SITE_URL = 'https://ccluster-lights-out.vercel.app'

export const PRICES = {
  source: 'https://nebius.com/prices',
  checked: '2026-12-14',
  note: 'Nebius on-demand, per GPU-hour, before tax. Nebius is one of the clouds CCluster names.',
  gpus: [
    { id: 'h100', label: 'H100', price: 4.5 },
    { id: 'l40s', label: 'L40S', price: 1.55, from: true },
  ],
}

// Measured on a real kind cluster running CCluster's operators and quickstart, 2026-12-14
// (evidence/RESULTS.md and evidence/logs/ in this repo).
export const MEASURED = {
  wakeSeconds: 21, // KEDA's scale-up to pod Ready, median of 5 runs (11 to 32 s)
  zeroStatus: 502, // all 88 requests sent while asleep or starting
  singleRuns: 3, // runs where one message went through a fresh nginx pod
  singleWoke: 0, // of those, runs where that one message woke the model
  setup: 'kind, CCluster operators and catalog at cdcaccc, quickstart Qwen2.5-0.5B on llama.cpp (CPU), KEDA 2.19, ingress-nginx 1.11.5 (4 pods), Prometheus 3.4.1',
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

// Run 1 of test 2 and the control that followed it (evidence/logs/markers.log, prom.tsv, whoserved.log).
export const RUN_LOG: { at: string; what: string; bad?: boolean; good?: boolean }[] = [
  { at: '08:33:31', what: 'All 4 ingress-nginx pods restarted. Model at 0 replicas.' },
  { at: '08:34:33', what: 'Message 1: 502 through nginx pod fg759. Its 502 counter appears at 1.', bad: true },
  { at: '+6 min', what: 'Wake query 0 in all 24 samples. Still 0 replicas.', bad: true },
  { at: '08:40:37', what: 'Message 2: 502 through pod p8zft, another new counter at 1.', bad: true },
  { at: '+6 min', what: 'Wake query 0 in all 23 samples. Still 0 replicas.', bad: true },
  { at: '08:47:40', what: 'Message 3 sent straight to pod fg759: its counter goes from 1 to 2.' },
  { at: '08:48:22', what: 'Wake query above 0. KEDA scales 0 to 1, 42 s after message 3.', good: true },
  { at: '08:48:48', what: 'Model pod Ready, 68 s after message 3.', good: true },
]

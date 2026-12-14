# Lights Out

When should a model served by [NVIDIA CCluster](https://github.com/NVIDIA/ccluster) go to sleep,
and does it wake up when someone writes?

Live: https://ccluster-lights-out.vercel.app

## The finding

CCluster's `inference_deployment` chart wakes a model from zero when
`rate(nginx_ingress_controller_requests[5m])` is above 0. That counter is kept per nginx pod and
per status code, and a new one starts at 1. So the first request a fresh nginx pod sends to a
sleeping model creates its counter at 1, `rate()` sees no rise, and KEDA never wakes the model.
On a real cluster running CCluster's operators and quickstart, one message through a fresh nginx
pod woke the model in 0 of 3 runs. A second message through the same nginx pod woke it every
time. Everything is in [`evidence/RESULTS.md`](evidence/RESULTS.md), with the raw logs.

A fix that counts new counters as activity is in the page's "A fix we tested" and in
[`evidence/query-test/`](evidence/query-test/), checked against Prometheus 3.4.1.

## The page

- The hero plays a day: people send messages as paper planes, nginx pods are doors with a bell
  that rings when the wake trigger can see a request, and the model server sleeps and wakes.
  Choose who uses it and whether nginx restarted overnight.
- "Knock on the doors yourself": send messages through each nginx pod and watch the counters.
- "What sleeping saves": GPU dollars a year against bounced messages, for the nap length you pick.
- "Paste your own values": your `hpa` block, checked with the chart's own rules and replayed.

## What is real

- **The rules.** `src/ccluster.ts` ports, line by line, what the chart does with its `hpa` values
  at commit `cdcaccc8bc5a256d89536fa81e9965c938a02bc1`:
  - `catalogs/deployments/scaling.go`: defaults (`minReplicas 1`, `maxReplicas 1`, `averageValue 2^53`)
    and `HPA.Validate()`, error messages copied word for word.
  - `catalogs/deployments/inference_deployment/templates/scaled-object.yaml`: `cooldownPeriod: 0`
    renders as 1800, `averageValue` outside 1 to 2^53 renders as 2^53, `pollingInterval: 30`, the
    wake trigger on `rate(nginx_ingress_controller_requests[5m])`.
- **The rest of the scaler** (`src/sim.ts`): KEDA polls every 30 s and scales 0 to 1 when a trigger is
  active, and back to 0 after `cooldownPeriod` with no active trigger. While awake the Kubernetes HPA
  runs its defaults: a 15 s sync and a 5-minute scale-down window.
- **Measured** (`src/facts.ts`, `evidence/`): the 502 a sleeping model returns, the missed
  wake-ups, and the 21 s median from KEDA's scale-up to pod Ready, from a kind cluster running
  CCluster's operators and quickstart model (Qwen2.5-0.5B-Instruct on llama.cpp, CPU). A big model
  on GPUs loads slower, so real waits are longer than the page shows.
- **Four nginx pods**: the catalog's ingress-nginx floor. Which pod takes each message is seeded
  random, like a load balancer.
- **Prices**: Nebius on-demand per GPU-hour, https://nebius.com/prices, checked 2026-12-14
  (H100 $4.50, L40S from $1.55). Nebius is one of the clouds CCluster's README names.

## What is made up

- The traffic. Each scenario is a seeded random week (`traffic()` in `src/sim.ts`).
- How long a reply takes (6 to 20 s) and how often a person retries after an error (every 20 s).
- "Nobody using it" means no message in the last 5 minutes and none in flight: the same window the
  wake trigger reads.
- The page's "Yes" for sleeping uses `maxReplicas: 3` and `averageValue: 4`, so a busy hour can add copies. "No"
  is the chart default.

## Run it

```bash
npm install
npm run dev
```

`npm test` checks the ported rules and the wake behavior. `?at=9.02` opens the day paused at 9:01 AM.

Built by Abdallah Safi as an independent job-application demo. Not made or endorsed by NVIDIA.
CCluster is Apache-2.0.

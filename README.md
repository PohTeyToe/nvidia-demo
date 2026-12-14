# Lights Out

When should a model served by [NVIDIA CCluster](https://github.com/NVIDIA/ccluster) go to sleep?

CCluster's `inference_deployment` chart can scale a model to zero with KEDA. Sleeping saves GPU
hours. The cost is the person who writes while it sleeps. This page plays a day of traffic
against CCluster's own autoscaling rules and shows both sides: dollars paid for a GPU nobody is
using, and people whose first message gets an error.

Live: https://nvidia-demo.vercel.app (see the note in "Deploy" if this moves)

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
- **Measured** (`src/facts.ts`, `EVIDENCE.md`): the HTTP status a sleeping model returns and the wake
  time, from a kind cluster running CCluster's quickstart model (Qwen2.5-0.5B-Instruct on llama.cpp,
  CPU). A big model on GPUs loads slower, so real waits are longer than the page shows.
- **Prices**: Nebius on-demand per GPU-hour, https://nebius.com/prices, checked 2026-12-14
  (H100 $4.50, L40S from $1.55). Nebius is one of the clouds CCluster's README names.

## What is made up

- The traffic. Each scenario is a seeded random week (`traffic()` in `src/sim.ts`).
- How long a reply takes (6 to 20 s) and how often a person retries after an error (every 20 s).
- "Nobody using it" means no message in the last 5 minutes and none in flight: the same window the
  wake trigger reads.
- The hero's "Yes" uses `maxReplicas: 3` and `averageValue: 4`, so a busy hour can add copies. "No"
  is the chart default.

## Run it

```bash
npm install
npm run dev
```

`?at=9.05` opens the day paused at 9:03 AM.

Built by Abdallah Safi as an independent job-application demo. Not made or endorsed by NVIDIA.
CCluster is Apache-2.0.

# CCluster inference_deployment scale-to-zero: measured results

All times UTC, 2026-12-14. Every number below comes from a file in this folder (raw logs in `logs/`); the file is named next to it.

## Setup

- **ccluster commit:** `cdcaccc8bc5a256d89536fa81e9965c938a02bc1` (main, 2026-12-10, "test(catalogs): guard in-place inference session affinity (#373)").
- **Path: operator path, not the helm fallback.** One kind cluster (`ccluster-cp`) registers itself, following README "Developing CCluster" and `examples/quickstart/`. The one difference from the README: Go is not installed on this box, so instead of `make build load deploy` I installed the published dev build of this same commit: charts `oci://ghcr.io/nvidia/charts/ccluster-cp` and `ccluster-ip` at `0.1.2-dev.237`, images `ghcr.io/nvidia/ccluster-{cp,ip}-operator:cdcaccc8bc5a`. I used the `make deploy-cp` settings (Argo CD on, DNS off, base domain `example.com`). Argo CD synced every catalog chart from GitHub at `cdcaccc8bc5a` (`setup.log`, `versions.txt`).
- What I applied, in order: `examples/quickstart/manifests/v1alpha1_cclinfraplane.yaml`. Then, through `examples/quickstart/helm/componentset` in namespace `ccluster-quickstart` with `infraPlane=ccluster-local`: `metrics-server` (with the kind `--kubelet-insecure-tls` value uncommented), `dependencies` (`dependencies-values.yaml` unchanged), and `qwen` (`qwen-values.yaml` plus the `hpa` block below). I did not apply `manifests/v1alpha1_cclcomponentset.yaml`, because its keda and argo-rollouts components duplicate the ones in `dependencies`. Copies of all values files are in `values/`.
- `hpa` for the main runs: `minReplicas: 0, maxReplicas: 2, averageValue: 1, cooldownPeriod: 120`. The rendered ScaledObject is in `rendered-scaledobject.yaml` (and `logs/rendered-scaledobject-default-cooldown.yaml` for the 1800 run). Note that `initialCooldownPeriod` takes the same value as `cooldownPeriod`.
- Model URL: `https://qwen.nginx.ccluster-local.ccluster-quickstart.example.com`, called with `curl -k --resolve ...:443:172.18.0.3`. That IP is the ingress LoadBalancer address from cloud-provider-kind (the private-ingress-IP route from the quickstart). No DNS and no Let's Encrypt.
- Timings: setup started 08:20:44, operators were up at 08:22:37, dependencies took 08:23:52 to 08:29:58, and qwen was RolloutComplete at 08:31:00.

### Versions (`versions.txt`)

| Component | Version |
| --- | --- |
| kind / node | kind v0.33.0, kindest/node v1.37.0 (Kubernetes v1.37.0), containerd 2.3.4 |
| cloud-provider-kind | v0.12.0 |
| KEDA | 2.19.0 (chart 2.19.0), 2 operator replicas (catalog default) |
| ingress-nginx | controller v1.11.5 (chart 4.11.5), 4 replicas (catalog default; HPA min 4) |
| Prometheus | v3.4.1 (kube-prometheus-stack 73.1.0); ingress-nginx scraped every 30 s, envoy every 15 s |
| Istio | 1.32.0 (base, istiod, cni, gateway) |
| Argo Rollouts | v1.7.2 (chart 2.37.7) |
| Argo CD | v3.5.1 |
| llama.cpp image | `ghcr.io/ggml-org/llama.cpp:server-b11706` (fingerprint b11706-f74e2fa6a), 309,301,648 bytes |
| Others | cert-manager v1.21.3, metrics-server v0.7.2, kubectl v1.37.4, helm v4.3.3, docker 29.1.3 |

### The rendered triggers (copied from `rendered-scaledobject.yaml`, `pollingInterval: 30`)

- Trigger 1 (`s0-prometheus`, threshold 1): `sum( max by (pod) ( envoy_http_downstream_rq_active{ namespace="qwen", deployment_id="qwen", http_conn_manager_prefix="inbound_0.0.0.0_8080" } ) ) or on() vector(0)`
- Trigger 2 (`s1-prometheus`, threshold 1, activationThreshold 0), the **wake query**: `clamp_max( sum( rate( nginx_ingress_controller_requests{ exported_namespace="qwen", ingress="qwen", }[5m] ) ), 1 ) or on() vector(0)`

### Loggers (`scripts/`)

- `state-logger.sh` → `state.tsv`: every 5 s, the rollout's spec/status/ready replicas, ScaledObject Ready/Active/Fallback, HPA desired/current, and pods.
- `prom-logger.sh` → `prom.tsv`: every 15 s, the wake query, the trigger-1 query, and every raw `nginx_ingress_controller_requests{exported_namespace="qwen",ingress="qwen"}` series as controller_pod|status|value.
- `event-logger.sh` → `events.log`: events in qwen and ingress-nginx.
- `req.sh` → `requests.tsv`: each curl with start/end, HTTP code, time_total and the first 300 bytes of the body. The User-Agent carries a tag, so `whoserved.sh` (→ `whoserved.log`, `ingress-access-scaletest.txt`) can find the controller pod that served each request in its access log.
- `markers.log`: the phase markers written by the drivers `t2.sh`, `control.sh`, `t3.sh`, `t5.sh` and `default-cooldown.sh`.
- `analyze.py` → `analysis-t3-t4.txt`, and `t2summary.py` → `analysis-t2.txt`, derive the tables below from those logs.

## 1. A request while at zero replicas

| What | Result | Runs |
| --- | --- | --- |
| HTTP status | **502 Bad Gateway** every time, never 503 | all 88 requests sent while at zero or before the pod was Ready (`requests.tsv`) |
| Body | nginx's default page: `<html> <head><title>502 Bad Gateway</title></head> <body> <center><h1>502 Bad Gateway</h1></center> <hr><center>nginx</center> </body> </html>` (150 bytes) | same |
| Time | median 19 ms, p90 93 ms, range 8 to 655 ms (curl time_total); the slower ones came while the host was loaded | same |
| Why 502 | The access log shows nginx proxying to the Service ClusterIP `10.96.190.42:8080` (upstream `qwen-qwen-istio-friendly-8080`), trying it 3 times, and getting 502 each time (`whoserved.log`, the t2-r1-req1 line) | |

The 502 is what feeds the wake trigger: these requests are counted in `nginx_ingress_controller_requests` with `status="502"`.

## 2. Does a request that creates a new counter series wake the deployment?

**Confirmed.** A request whose (controller_pod, status) series did not exist before shows up in Prometheus as a new series whose first sample is already 1. `rate()` over it is 0, so the wake query stays 0 and KEDA does not activate. A later request served by the **same** controller pod raises that series from 1 to 2, and that request wakes it. With 4 ingress-nginx replicas behind the LB, the second request can land on a different pod and create another new series; in run 1 it did, and nothing woke.

Method (`t2.sh`): delete all 4 ingress-nginx controller pods (new pod names mean fresh counters), wait until replicas=0, there are no pods, and the wake query is 0 for 60 s. Send ONE request, watch 6 min. Send a second request, watch 6 min. The wake query was sampled every 15 s (23 or 24 samples per window, `prom.tsv`). Data: `analysis-t2.txt`, `markers.log`, `whoserved.log`.

| Run | Request | Sent | HTTP | Controller pod | Wake query in next 6 min | KEDA activated | Pod Ready (5 s poll) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | req1 | 08:34:33.967 | 502, 12 ms | fg759 (new series `fg759\|502\|1`) | 0 in all 24 samples | no | no |
| 1 | req2 | 08:40:37.703 | 502, 12 ms | **p8zft** (another new series `p8zft\|502\|1`) | 0 in all 23 samples | no | no |
| 2 | req1 | 08:55:51.529 | 502, 26 ms | 2gd8t (new `2gd8t\|502\|1`) | 0 in all 23 samples | no | no |
| 2 | req2 | 09:01:54.804 | 502, 11 ms | 2gd8t (1→2) | 0.0037 from +36 s | yes, +27 s (09:02:22) | +43 s |
| 3 | req1 | 09:09:32.303 | 502, 13 ms | bdvnh (new `bdvnh\|502\|1`) | 0 in all 24 samples | no | no |
| 3 | req2 | 09:15:34.911 | 502, 11 ms | bdvnh (1→2) | 0.0037 from +40 s | yes, +47 s (09:16:22) | +62 s |

Run 1 ended after req2's 6-minute window with the deployment still at 0 (`markers.log` 08:46:41: `spec=0 pods=0 wake=0`). After run 1 I added an extra phase to `t2.sh` that keeps sending one request a minute until it wakes. Runs 2 and 3 never reached it, because they woke on req2.

**Control, counters not freshly reset** (`control.sh`). With a 502 series already present for pod fg759 (`fg759|502|1`, left over from run 1), I sent ONE request straight to fg759 through `kubectl port-forward pod/...:443`:

| Sent | HTTP | Series | Wake query | KEDA activated | Pod Ready |
| --- | --- | --- | --- | --- | --- |
| 08:47:40.225 | 502, 22 ms | fg759 502: 1→2 | 0.0037 from +21 s | yes, +42 s (08:48:22, "triggered by s1-prometheus") | +68 s |

**Seen once, before the tests:** the first request after deploy (an HTTP 200 at 08:31:20, served while the pod was up) created `hqs6v|200|1`. The wake query stayed 0, and KEDA scaled to zero at 08:32:22, the moment the 120 s initialCooldownPeriod ended (KEDA log, `keda-operator-*.log`).

**The same effect on the scale-down tail, from test 5:** in run 2, client-timed-out requests ended as new series (`d6c6v|499|1`, `jjhvw|504|1`, `pdx6f|504|1`), the wake query stayed 0, and the scale-down came 1m44s later (cooldown only). In run 3 the same kind of requests bumped series that already existed (`d6c6v|499` 1→3 and others); the wake query went to 0.0074 and the scale-down came 6m15s later (`prom.tsv` 10:39 to 10:40 and 11:00 to 11:01).

## 3. Wake time: from the first user request (retried every 5 s) to Ready and the first HTTP 200

Method (`t3.sh`): from zero and steady, send the request, and every 5 s after it returns send it again (16 max_tokens), until an HTTP 200. Counters were not reset first. Data: `analysis-t3-t4.txt`, `t3-<run>-pod.json` (Kubernetes condition times, 1 s resolution), `t3-<run>-qwen.log`. KEDA acts only on its 30 s poll; every activation event in this cluster landed at :22 or :52 past the minute.

| Run | Node state | Requests until 200 (all others 502) | KEDA activated | Pod created → container started | Pod Ready | First 200 sent → completed | Time spent in that first generation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| w1 | image cached | 16 | +53.8 s | +53.8 → +54.8 s | **+74.8 s** | +79.8 → **+106.3 s** | 26.1 s |
| w2 | image cached | 10 | +22.4 s | +22.4 → +23.4 s | **+43.4 s** | +47.9 → **+66.4 s** | 18.4 s |
| w3 | image cached | 9 | +26.4 s | +26.4 → +27.4 s | **+37.4 s** | +43.0 → **+58.3 s** | 15.2 s |
| c1 | image removed from the node (`crictl rmi`) | 12 | +22.5 s | +22.5 → +42.5 s (pull 19.373 s) | **+54.5 s** | +59.2 → **+78.1 s** | 18.3 s |
| s1 | image cached, Istio sidecar on (see 5) | 8 | +7.1 s | +7.1 → +17.1 s | **+38.1 s** | +39.9 → **+90.4 s** | 50.3 s |
| d1 | image cached, cooldown 1800 | 8 | +15.3 s | +16.3 → +17.3 s | **+38.3 s** | +44.7 → **+97.0 s** | 50.4 s |

- Activation to Ready was 20 to 21 s in w1 and w2, 11 s in w3, and 32 s in c1 (19.4 s of that was the image pull). In the llama.cpp log, 5.2 to 5.4 s pass between `llama_server: initializing` and `loading model` in all six runs, then 2.4 to 9.1 s more until `model loaded`; the readiness probe runs every 10 s.
- **Model cache: not measured.** The quickstart's values leave `enableNodeModelCache: false` and mount no volume, so every new pod starts with an empty container filesystem and `--hf-repo` has to get the GGUF again. I did not separately confirm that the ~5 s gap before `loading model` is the download.
- **Cold node**, run c1: there is a single kind node, so "cold" means I removed the llama.cpp image from it before the run. The pull took 19.373 s for 309 MB (`events.log`). This is one run, as asked.
- The first generation on a new pod was slow: 0.32 to 1.20 tokens/s at eval in the six runs (w1 0.66, w2 0.80, w3 1.20, c1 0.76, s1 0.32, d1 0.32) (`t3-*-qwen.log` print_timing). The very first request after deploy got 5.57 tokens/s. llama.cpp logs `n_threads = 6` against a 2-CPU limit. The box was also shared with other work (see "What went wrong"). I did not isolate the cause.
- Wake from a single request with no retries (from test 2 and the control): KEDA activated at +27, +42 and +47 s, and the pod was Ready at +43, +62 and +68 s after the waking request.

## 4. Scale-down tail: from the end of the last request to replicas 0

KEDA timing comes from `KEDAScaleTargetDeactivated` events. "Spec 0 seen" and "pod gone" come from the driver's 5 s polls. In every run the pod was gone at the first poll after spec went to 0. "Wake query 0" is the first 15 s sample at 0.

| Run | cooldownPeriod | Wake query back to 0 | ScaledObject Active=False | KEDA deactivated (replicas 0) | Pod gone |
| --- | --- | --- | --- | --- | --- |
| w1 | 120 | +266.8 s | +280.6 s | **+367.5 s** (6m08s) | +372.4 s |
| w2 | 120 | +262.8 s | +259.4 s | **+346.1 s** (5m46s) | +347.6 s |
| w3 | 120 | +309.5 s | +299.7 s | **+388.1 s** (6m28s) | +391.9 s |
| c1 | 120 | +286.2 s | +279.4 s | +364.4 s | +369.4 s |
| s1 (sidecar) | 120 | +295.9 s | +311.0 s | +396.7 s | +403.4 s |
| control, t2 runs 2 and 3 (single waking 502) | 120 | | | +402 s, +387 s, +407 s | |
| d1 | **1800 (chart default; `hpa.cooldownPeriod` omitted)** | +311.3 s | +313.0 s | **+2078.4 s** (34m38s) | +2085.3 s |

With the chart default the tail was 34m38s for one run: about 5 min for the wake query to reach 0, plus the 1800 s cooldown (`rendered-scaledobject-default-cooldown.yaml`: cooldownPeriod 1800, initialCooldownPeriod 1800). With cooldown 120 the tail is about 5 to 6.5 minutes: the wake query falls back to 0 once the `[5m]` window no longer holds a rise, and KEDA scales to zero at the first poll more than 120 s after the last poll that saw the trigger active. Main runs (w1 to w3): 346 to 388 s. All 8 cooldown-120 tails in the table: 346 to 407 s.

## 5. 1 → 2 scale-up with 4 concurrent long generations (averageValue 1)

Method (`t5.sh`): wake to 1 replica (retry until 200), then send 4 concurrent requests (`max_tokens` 1200, or 400 in run 3) and time until the second pod is Ready. Data: `t5-*-pods.json`, `events.log`, `prom.tsv`, `state.tsv`.

**With the quickstart as documented, it never scales to 2, and in-flight requests get killed.** The qwen namespace has no `istio-injection` label, so the pod has no Envoy sidecar, `envoy_http_downstream_rq_active` does not exist in Prometheus, and trigger 1 always evaluates to `vector(0)`. The label comes from `catalogs/namespace_base`; `catalogs/deployments/deployments.go` says the deployment charts "assume the namespace has had catalogs/namespace_base installed first", but the quickstart does not install it.

| Run | Config | Result |
| --- | --- | --- |
| 1 | quickstart (no sidecar) | Trigger 1 was 0 for the whole run, HPA desired stayed 1, and no second pod. 4 requests were sent at 09:58:30. One finished with 200 after 28 s. At 10:04:52 KEDA deactivated (1→0) **while the other 3 were still generating**, and those 3 got **HTTP 502 after 413 s**. Their 502s then re-woke the deployment at 10:05:52 (a new pod). |
| 2 | namespace labelled `istio-injection=enabled` | 4 requests sent 10:24:37.4. Trigger 1 = 4 at 10:24:42. HPA "New size: 2; reason: external metric s0-prometheus above target" at 10:25:02 (**+25 s**). Second pod created 10:25:02, Ready 10:25:37 (**+60 s**). |
| 3 | same, max_tokens 400 | 4 requests sent 10:45:05.0. HPA to 2 at 10:45:21 (**+16 s**). Second pod created 10:45:21, Ready 10:46:10 (**+65 s**). |

- In runs 2 and 3, 2 replicas stayed up for the whole 15 minutes the requests were in flight. Generation was very slow (0.26 to 0.30 tokens/s per slot), and 7 of the 8 long requests hit my 900 s client timeout (HTTP 000); one got a 200 after 52 s.
- Run 3 started with an extra scale-up: 9 s after waking from zero (10:43:22 to 10:43:31) the HPA went 1→2 with an empty reason while trigger 1 was 0, then back to 1 at 10:44:50 ("All metrics below target"). Run 2 had ended at 2 replicas less than 5 min earlier, so this is consistent with the HPA's default 300 s scale-down stabilization window still holding the old "2". That is an inference; I did not test it.
- With the sidecar, the wake still worked (run s1 above): pod Ready at +38.1 s, and the first 200 was sent after Ready and took 50.3 s inside llama.cpp.
- The sidecar variant only adds the `istio-injection=enabled` label. I did not install the rest of `namespace_base`: its PeerAuthentication is `STRICT`, and the ingress-nginx pods here have no sidecar, so I expect it would refuse their plaintext connections. That is untested.

## What went wrong / not measured

- **The box was shared and heavily loaded during the later runs.** At 10:58 the load average was 63 on 6 CPUs and swap was 11.4 of 11.7 GB used, from other users' java, python and chrome processes. Host load is logged in `host-load.tsv` only from 10:59 on. At 08:19 the load was 0.70 and 12 GB was available. All generation-speed numbers, and probably the Ready times of test 5 and run d1, are affected. The KEDA and Prometheus timing is dominated by the 30 s scrape and poll intervals, which load does not change.
- The pod column in `state.tsv` was empty until 08:54:05 because of a wrong label selector in my logger (fixed and noted in `markers.log`). Replica counts and conditions were correct the whole time. In test 2 run 1 and the control, the "no pods" check inside `wait_zero_steady` was therefore ineffective, but replicas=0 was still checked.
- `events.log` re-lists old events whenever its watch restarts. The analysis uses each event's own timestamp, not the time it was received.
- The control run's pod JSON was not saved (the capture command was killed). Its Ready time comes from `state.tsv` (5 s polling).
- "Cold node" was emulated by deleting the image from the single node. It is not a fresh node.
- Model-cached wake (image and model both on the node) was not measured, because the quickstart has no model cache.
- Host change: I raised `fs.inotify.max_user_instances` from 128 to 512 and `max_user_watches` from 127045 to 524288 with `sysctl -w` (not persistent), as the repo's `check-kind-host` recommends for Istio. I restored the original values at cleanup (`host-changes.log`).

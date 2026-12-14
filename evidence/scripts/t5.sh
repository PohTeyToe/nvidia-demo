#!/usr/bin/env bash
# Test 5: wake to 1 replica (retry every 5 s until HTTP 200), then 4 concurrent long generations;
# time to the second pod Ready. Then no traffic until back to zero.
. "$(dirname "$0")/lib.sh"; run=$1; mt=${2:-1200}
mark "T5 run $run START"
wait_zero_steady 60
n=0; while true; do n=$((n+1)); code=$($ROOT/evidence/scripts/req.sh t5-$run-wake$n | cut -f4); [ "$code" = 200 ] && break; [ $n -ge 240 ] && exit 1; sleep 5; done
mark "T5 run $run at 1 replica, first 200 at request $n; sending 4 concurrent generations max_tokens=$mt"
for i in 1 2 3 4; do $ROOT/evidence/scripts/req.sh t5-$run-long$i $mt > /dev/null & done
mark "T5 run $run 4 CONCURRENT SENT"
# Wait for a second Ready pod (or 10 min)
for i in $(seq 1 120); do
  r=$(kubectl -n qwen get rollout qwen -o jsonpath='{.status.readyReplicas}')
  [ "${r:-0}" -ge 2 ] && break; sleep 5
done
mark "T5 run $run readyReplicas=$r"
kubectl -n qwen get pods -l platform.centml.ai/deployment-id=qwen -o json | jq '[.items[] | {name:.metadata.name, created:.metadata.creationTimestamp, conditions:[.status.conditions[]|{type,status,lastTransitionTime}]}]' > $LOGS/t5-$run-pods.json
for p in $(kubectl -n qwen get pods -l platform.centml.ai/deployment-id=qwen -o name); do kubectl -n qwen logs $p -c user-container --timestamps > $LOGS/t5-$run-${p#pod/}.log 2>&1; done
wait
mark "T5 run $run 4 generations finished; waiting for scale to zero"
while [ "$(spec_replicas)" != 0 ]; do sleep 5; done
mark "T5 run $run ROLLOUT SPEC 0"
while [ "$(qwen_pods)" != 0 ]; do sleep 5; done
mark "T5 run $run NO QWEN PODS; END"

#!/usr/bin/env bash
# Test 3 + 4, one run: from zero, a user request retried every 5 s until the first HTTP 200;
# then no traffic until KEDA scales back to zero (scale-down tail from the last request).
# t3.sh <run-label> [cold]   cold = remove the llama.cpp image from the kind node first.
. "$(dirname "$0")/lib.sh"; run=$1; mode=${2:-warm}
mark "T3 run $run ($mode) START"
wait_zero_steady 60
if [ "$mode" = cold ]; then
  mark "T3 run $run removing llama.cpp image from node"
  docker exec ccluster-cp-control-plane crictl rmi ghcr.io/ggml-org/llama.cpp:server-b11706 2>&1 | tee -a $LOGS/markers.log
fi
mark "T3 run $run FIRST REQUEST"
n=0
while true; do
  n=$((n+1))
  line=$($ROOT/evidence/scripts/req.sh t3-$run-$n)
  code=$(echo "$line" | cut -f4)
  [ "$code" = 200 ] && break
  [ $n -ge 240 ] && { mark "T3 run $run GAVE UP after $n requests"; exit 1; }
  sleep 5
done
mark "T3 run $run FIRST 200 at request $n"
pod=$(kubectl -n qwen get pods -l platform.centml.ai/deployment-id=qwen -o jsonpath='{.items[0].metadata.name}')
kubectl -n qwen get pod $pod -o json | jq '{name:.metadata.name, created:.metadata.creationTimestamp, conditions:.status.conditions, containerStatuses:[.status.containerStatuses[]|{name,ready,state,lastState}]}' > $LOGS/t3-$run-pod.json
kubectl -n qwen logs $pod -c user-container --timestamps > $LOGS/t3-$run-qwen.log 2>&1
mark "T3 run $run LAST REQUEST was request $n; waiting for scale to zero (no traffic)"
while [ "$(spec_replicas)" != 0 ]; do sleep 5; done
mark "T3 run $run ROLLOUT SPEC 0"
while [ "$(qwen_pods)" != 0 ]; do sleep 5; done
mark "T3 run $run NO QWEN PODS; END"

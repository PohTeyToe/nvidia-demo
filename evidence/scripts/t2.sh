#!/usr/bin/env bash
# Test 2, one run: reset counters, wait at zero, ONE request, watch 6 min, second request, watch 6 min.
. "$(dirname "$0")/lib.sh"; run=$1
mark "T2 run $run START"
reset_ingress_counters
wait_zero_steady 60
mark "T2 run $run REQ1 send"; $ROOT/evidence/scripts/req.sh t2-r$run-req1
sleep 2; $ROOT/evidence/scripts/whoserved.sh t2-r$run-req1 >/dev/null
watch_for 360 "t2-r$run after req1"
mark "T2 run $run REQ2 send"; $ROOT/evidence/scripts/req.sh t2-r$run-req2
sleep 2; $ROOT/evidence/scripts/whoserved.sh t2-r$run-req2 >/dev/null
watch_for 360 "t2-r$run after req2"
# Extra (beyond the brief's two requests): if still not awake, one request through the LB every
# 60 s until the ScaledObject turns Active or 10 more requests, to find the request that wakes it.
k=2
while [ "$(spec_replicas)" = 0 ] && [ $k -lt 12 ]; do
  k=$((k+1)); mark "T2 run $run EXTRA REQ$k send"; $ROOT/evidence/scripts/req.sh t2-r$run-req$k
  sleep 2; $ROOT/evidence/scripts/whoserved.sh t2-r$run-req$k >/dev/null
  for i in $(seq 1 12); do [ "$(spec_replicas)" != 0 ] && break; sleep 5; done
done
mark "T2 run $run END: spec=$(spec_replicas) after $k requests"

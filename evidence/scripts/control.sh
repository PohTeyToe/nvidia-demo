#!/usr/bin/env bash
# Control: counters NOT reset. Send ONE request straight to a controller pod that already has a
# series for the qwen ingress (via kubectl port-forward to that pod), then watch 6 min.
# control.sh <label> <controller-pod>
. "$(dirname "$0")/lib.sh"; label=$1; cpod=$2
mark "CONTROL $label START target pod $cpod; series now: $(promq "$RAW_Q" | jq -r '[.data.result[]|"\(.metric.controller_pod)|\(.metric.status)|\(.value[1])"]|join(",")')"
wait_zero_steady 30
kubectl -n ingress-nginx port-forward pod/$cpod 18443:443 > $LOGS/pf-$label.log 2>&1 & pf=$!
sleep 3
mark "CONTROL $label REQ send (direct to $cpod)"
TGT_IP=127.0.0.1 TGT_PORT=18443 $ROOT/evidence/scripts/req.sh ctl-$label
sleep 2; $ROOT/evidence/scripts/whoserved.sh ctl-$label >/dev/null
kill $pf
watch_for 360 "control $label"
mark "CONTROL $label END"

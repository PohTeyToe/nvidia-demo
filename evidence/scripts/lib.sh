. "$(dirname "${BASH_SOURCE[0]}")/env.sh"
mark() { echo -e "$(utc)\t$*" | tee -a $LOGS/markers.log; }
wake_val() { promq "$WAKE_Q" | jq -r '.data.result[0].value[1] // "none"'; }
spec_replicas() { kubectl -n qwen get rollout qwen -o jsonpath='{.spec.replicas}'; }
qwen_pods() { kubectl -n qwen get pods -l platform.centml.ai/deployment-id=qwen --no-headers 2>/dev/null | wc -l; }
reset_ingress_counters() {
  mark "RESET ingress-nginx: deleting controller pods $(kubectl -n ingress-nginx get pods -l app.kubernetes.io/component=controller -o name | tr '\n' ' ')"
  kubectl -n ingress-nginx delete pods -l app.kubernetes.io/component=controller --wait=true >/dev/null
  sleep 5
  kubectl -n ingress-nginx wait --for=condition=Ready pods -l app.kubernetes.io/component=controller --timeout=300s >/dev/null
  mark "RESET done: new controller pods $(kubectl -n ingress-nginx get pods -l app.kubernetes.io/component=controller -o name | tr '\n' ' ')"
}
# Wait until replicas 0, no qwen pods, wake query 0 for $1 seconds in a row.
wait_zero_steady() {
  local need=${1:-60} ok=0
  mark "WAIT zero-steady (${need}s of replicas=0, no pods, wake=0)"
  while [ $ok -lt $need ]; do
    if [ "$(spec_replicas)" = 0 ] && [ "$(qwen_pods)" = 0 ] && [ "$(wake_val)" = 0 ]; then ok=$((ok+15)); else ok=0; fi
    sleep 15
  done
  mark "ZERO-STEADY reached"
}
# Wait until the rollout spec is >0 or $1 seconds pass; prints the elapsed state
watch_for() { local secs=$1 label=$2; mark "WATCH $label for ${secs}s"; sleep $secs; mark "WATCH $label end: spec=$(spec_replicas) pods=$(qwen_pods) wake=$(wake_val)"; }

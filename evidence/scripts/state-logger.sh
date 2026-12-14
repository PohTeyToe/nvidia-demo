#!/usr/bin/env bash
# Every 5 s: rollout replicas, ScaledObject conditions, HPA, qwen pods. One TSV line per poll.
. "$(dirname "$0")/env.sh"
out=$LOGS/state.tsv
[ -s "$out" ] || echo -e "utc\trollout_spec\trollout_status\trollout_ready\tso_ready\tso_active\tso_fallback\thpa_desired\thpa_current\tpods(name:phase:ready:started)" >> "$out"
while true; do
  t=$(utc)
  j=$(kubectl -n qwen get rollout/qwen scaledobject/qwen-scaledobject hpa/keda-hpa-qwen-scaledobject -o json 2>/dev/null)
  p=$(kubectl -n qwen get pods -l platform.centml.ai/deployment-id=qwen -o json 2>/dev/null | jq -r '[.items[] | "\(.metadata.name):\(.status.phase):\((.status.containerStatuses // [])|map(select(.name=="user-container")|.ready)|first // false):\(.metadata.deletionTimestamp // "-")"] | join(",")')
  echo "$j" | jq -r --arg t "$t" --arg p "$p" '
    (.items[]|select(.kind=="Rollout")) as $r | (.items[]|select(.kind=="ScaledObject")) as $s | ((.items[]|select(.kind=="HorizontalPodAutoscaler")) // {}) as $h |
    def c(n): ($s.status.conditions // [] | map(select(.type==n))|first|.status // "?");
    [$t, ($r.spec.replicas//0), ($r.status.replicas//0), ($r.status.readyReplicas//0), c("Ready"), c("Active"), c("Fallback"), ($h.status.desiredReplicas//"-"), ($h.status.currentReplicas//"-"), ($p|if .=="" then "-" else . end)] | @tsv' >> "$out" 2>/dev/null || echo -e "$t\tERROR" >> "$out"
  sleep 5
done

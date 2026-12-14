#!/usr/bin/env bash
# Every 15 s: value of the wake query (trigger 2), the in-flight query (trigger 1), and every raw
# nginx_ingress_controller_requests series for the qwen ingress (controller_pod, status, value).
. "$(dirname "$0")/env.sh"
out=$LOGS/prom.tsv
[ -s "$out" ] || echo -e "utc\twake_query\tinflight_query\traw_series(controller_pod|status|value)" >> "$out"
while true; do
  t=$(utc)
  w=$(promq "$WAKE_Q" | jq -r '.data.result[0].value[1] // "none"' 2>/dev/null)
  f=$(promq "$INFLIGHT_Q" | jq -r '.data.result[0].value[1] // "none"' 2>/dev/null)
  r=$(promq "$RAW_Q" | jq -r '[.data.result[] | "\(.metric.controller_pod)|\(.metric.status)|\(.value[1])"] | sort | join(",")' 2>/dev/null)
  echo -e "$t\t${w:-ERR}\t${f:-ERR}\t${r:--}" >> "$out"
  sleep 15
done

#!/usr/bin/env bash
# Streams Kubernetes events in qwen and ingress-nginx, each line prefixed with the local UTC receive time.
. "$(dirname "$0")/env.sh"
for ns in qwen ingress-nginx; do
  ( while true; do
      kubectl -n $ns get events --watch-only -o jsonpath='{.lastTimestamp}{.eventTime} {.type} {.reason} {.involvedObject.kind}/{.involvedObject.name}: {.message}{"\n"}' 2>&1 \
      | while IFS= read -r l; do echo "$(utc) [$ns] $l"; done >> $LOGS/events.log
      sleep 2
    done ) &
done
wait

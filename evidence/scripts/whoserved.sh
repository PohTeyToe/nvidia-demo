#!/usr/bin/env bash
# whoserved.sh <tag> : finds the request's access-log line in each ingress-nginx controller pod.
. "$(dirname "$0")/env.sh"
for p in $(kubectl -n ingress-nginx get pods -l app.kubernetes.io/component=controller -o name); do
  kubectl -n ingress-nginx logs $p --since=2h 2>/dev/null | grep -F "scaletest/$1\"" | sed "s|^|${p#pod/} |"
done | tee -a $LOGS/whoserved.log

#!/usr/bin/env bash
# Evaluates the chart's wake query and a fixed one every 15 s while requests arrive.
set -u
cd "$(dirname "$0")"
python3 exporter.py & EXP=$!
docker run -d --rm --name promtest --network host -v "$PWD/prometheus.yml:/etc/prometheus/prometheus.yml:ro" quay.io/prometheus/prometheus:v3.4.1 --config.file=/etc/prometheus/prometheus.yml --web.listen-address=:19090 >/dev/null
SEL='nginx_ingress_controller_requests{exported_namespace="team-a",ingress="qwen"}'
OLD="clamp_max(sum(rate(${SEL}[5m])), 1) or on() vector(0)"
NEW="clamp_max((sum(rate(${SEL}[5m])) or on() vector(0)) + (count(${SEL} unless ${SEL} offset 5m) or on() vector(0)), 1)"
q() { curl -s --data-urlencode "query=$1" http://127.0.0.1:19090/api/v1/query | python3 -c 'import sys,json; r=json.load(sys.stdin)["data"]["result"]; print(r[0]["value"][1] if r else "empty")'; }
hit() { curl -s -X POST "http://127.0.0.1:19100/hit?pod=$1&status=$2" >/dev/null; echo "$(date -u +%T) HIT pod=$1 status=$2"; }
sleep 20
echo "utc old new"
t0=$(date +%s)
plan() { # seconds-since-start action
  case $1 in
    60) hit a 502;;      # first request on fresh pod a
    420) hit b 502;;     # 6 min later, first on fresh pod b
    780) hit a 502;;     # 6 min later, second on pod a
  esac
}
for ((s=0; s<=1140; s+=15)); do
  for a in $(seq $((s-14)) $s); do [ $a -ge 0 ] && plan $a; done
  echo "$(date -u +%T) +${s}s old=$(q "$OLD") new=$(q "$NEW")"
  sleep 15
done
docker stop promtest >/dev/null; kill $EXP
echo DONE

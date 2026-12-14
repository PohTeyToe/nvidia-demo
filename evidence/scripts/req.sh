#!/usr/bin/env bash
# req.sh <tag> [max_tokens] : one chat request through the ingress LB, logged to requests.tsv.
# The User-Agent carries the tag so the serving controller pod can be found in its access log.
. "$(dirname "$0")/env.sh"
tag=$1; mt=${2:-16}
[ -s $LOGS/requests.tsv ] || echo -e "start_utc\tend_utc\ttag\thttp_code\ttime_total_s\tbody(first 300 chars)" >> $LOGS/requests.tsv
s=$(utc)
res=$(curl -sk -m 900 -A "scaletest/$tag" -o >(head -c 300 > /tmp/sc_body_$$) -w '%{http_code}\t%{time_total}' \
  --resolve "$HOST:${TGT_PORT:-443}:${TGT_IP:-$INGRESS}" "https://$HOST:${TGT_PORT:-443}/v1/chat/completions" -H 'Content-Type: application/json' \
  -d "{\"messages\":[{\"role\":\"user\",\"content\":\"Write a long story about a lighthouse keeper.\"}],\"max_tokens\":$mt}")
e=$(utc); sleep 0.2
b=$(tr '\n\t' '  ' < /tmp/sc_body_$$ 2>/dev/null); rm -f /tmp/sc_body_$$
echo -e "$s\t$e\t$tag\t$res\t$b" | tee -a $LOGS/requests.tsv

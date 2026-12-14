#!/usr/bin/env bash
# Every 30 s: host load average and memory, since this box is shared with other work.
. "$(dirname "$0")/env.sh"
while true; do echo -e "$(utc)\t$(cut -d' ' -f1-3 /proc/loadavg)\t$(free -m | awk '/Mem:/{print "mem_avail_MiB="$7} /Swap:/{print "swap_used_MiB="$3}' | tr '\n' ' ')" >> $LOGS/host-load.tsv; sleep 30; done

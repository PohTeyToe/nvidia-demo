"""Summarize test-2 / control watch windows from markers.log, prom.tsv, events.log. Usage: python3 -I t2summary.py <logs-dir>"""
import csv, re, sys
from datetime import datetime, timedelta
L = sys.argv[1]
ts = lambda s: datetime.fromisoformat(s.replace('Z', '+00:00'))
rows = lambda n: [r for r in csv.reader(open(f'{L}/{n}'), delimiter='\t') if r and r[0].startswith('20')]
marks, prom, reqs = rows('markers.log'), rows('prom.tsv'), rows('requests.tsv')
acts = [ts(l.split()[2].replace('null', '')) for l in open(f'{L}/events.log') if ' KEDAScaleTargetActivated ' in l]
acts = sorted(set(acts))
served = {}
for l in open(f'{L}/whoserved.log'):
    m = re.search(r'^(\S+) .*"scaletest/([^"]+)"', l)
    if m: served[m.group(2)] = m.group(1).rsplit('-', 1)[1]
for r in reqs:
    tag = r[2]
    if not (tag.startswith('t2-') or tag.startswith('ctl-')): continue
    t0 = ts(r[0]); t1 = t0 + timedelta(seconds=360)
    w = [(ts(p[0]), p[1], p[3]) for p in prom if t0 <= ts(p[0]) <= t1]
    vals = [float(x[1]) for x in w if x[1] not in ('none', 'ERR')]
    first_pos = next((x[0] for x in w if x[1] not in ('0', 'none', 'ERR')), None)
    act = next((a for a in acts if t0 <= a <= t1), None)
    print(f"{tag}: sent {r[0]} HTTP {r[3]} in {float(r[4])*1000:.0f} ms, controller pod {served.get(tag, '?')}; "
          f"{len(w)} wake-query samples in next 6 min, max {max(vals) if vals else 'n/a'}; "
          f"first >0 at {'+%.0fs' % (first_pos - t0).total_seconds() if first_pos else 'never'}; "
          f"KEDA activated {'+%.0fs' % (act - t0).total_seconds() if act else 'no'}; series at end: {w[-1][2] if w else '?'}")

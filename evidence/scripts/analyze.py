"""Derive per-run timings for tests 3/4 from the raw logs. Usage: python3 -I analyze.py <logs-dir> <run>..."""
import csv, json, re, sys
from datetime import datetime
L = sys.argv[1]
def ts(s): return datetime.fromisoformat(s.replace('Z', '+00:00'))
def rows(name): return [r for r in csv.reader(open(f'{L}/{name}'), delimiter='\t') if r and r[0].startswith('20')]
marks, reqs, state, prom = rows('markers.log'), rows('requests.tsv'), rows('state.tsv'), rows('prom.tsv')
events = [l.rstrip('\n') for l in open(f'{L}/events.log')]
def first_after(items, t0, pred, t1=None):
    for r in items:
        t = ts(r[0])
        if t >= t0 and (t1 is None or t <= t1) and pred(r): return t
def ev_after(t0, reason):
    for l in events:
        if f' {reason} ' in l and '[qwen]' in l:
            t = ts(l.split()[2].replace('null', ''))  # the event's own lastTimestamp, not receive time
            if t >= t0: return t
for run in sys.argv[2:]:
    m = {r[1]: ts(r[0]) for r in marks if f'T3 run {run} ' in r[1] or f'T3 run {run}(' in r[1]}
    t_end = next(v for k, v in m.items() if 'NO QWEN PODS' in k)
    rr = [r for r in reqs if r[2].startswith(f't3-{run}-')]
    t_first = ts(rr[0][0])
    codes = {}
    for r in rr: codes[r[3]] = codes.get(r[3], 0) + 1
    ok = next(r for r in rr if r[3] == '200')
    pod = json.load(open(f'{L}/t3-{run}-pod.json'))
    cond = {c['type']: ts(c['lastTransitionTime']) for c in pod['conditions']}
    started = ts(next(c for c in pod['containerStatuses'] if c['name'] == 'user-container')['state']['running']['startedAt'])
    wake_pos = first_after(prom, t_first, lambda r: r[1] not in ('0', 'none', 'ERR'))
    act = ev_after(t_first, 'KEDAScaleTargetActivated')
    t_last = ts(ok[1])
    inactive = first_after(state, t_last, lambda r: r[5] == 'False')
    wake_zero = first_after(prom, t_last, lambda r: r[1] == '0')
    deact = ev_after(t_last, 'KEDAScaleTargetDeactivated')
    spec0 = next(v for k, v in m.items() if 'ROLLOUT SPEC 0' in k)
    d = lambda a, b: f'{(b - a).total_seconds():.1f}' if a and b else 'n/a'
    print(f'## run {run}')
    print(f'requests sent: {len(rr)} {codes}; first request {t_first:%H:%M:%S.%f}'[:-3])
    print(f'wake query first >0 (15s poll): +{d(t_first, wake_pos)} s')
    print(f'KEDAScaleTargetActivated event: +{d(t_first, act)} s')
    print(f'pod created +{d(t_first, ts(pod["created"]))} s, container started +{d(t_first, started)} s, pod Ready +{d(t_first, cond["Ready"])} s (activation->Ready {d(act, cond["Ready"])} s)')
    print(f'first 200: request #{ok[2].split("-")[-1]} sent +{d(t_first, ts(ok[0]))} s, completed +{d(t_first, t_last)} s (that request took {ok[4]} s)')
    print(f'scale-down from last request end {t_last:%H:%M:%S}: wake query 0 at +{d(t_last, wake_zero)} s, SO Active=False +{d(t_last, inactive)} s, KEDAScaleTargetDeactivated +{d(t_last, deact)} s, rollout spec 0 seen +{d(t_last, spec0)} s, pod gone +{d(t_last, t_end)} s')

#!/usr/bin/env python3
"""Extract maintainer-confirmed duplicate pairs from a yugabyte-db issue dump (JSONL from fetch_issues.py).
Ground truth = a 'Duplicate of #N' comment (GitHub's own duplicate syntax) or a MarkedAsDuplicateEvent whose canonical is another issue."""
import json, re, sys, collections
src, out = sys.argv[1], sys.argv[2]
RX = re.compile(r'(?:duplicate|dup|dupe)\s+(?:of|to)\s+(?:issue\s+)?(?:https://github\.com/yugabyte/yugabyte-db/issues/|#)(\d+)', re.I)
issues = {}
for line in open(src):
    d = json.loads(line); issues[d['number']] = d
pairs = []
for n, d in issues.items():
    cands = []
    for ev in (d.get('timelineItems') or {}).get('nodes', []):
        if ev.get('__typename') == 'MarkedAsDuplicateEvent':
            c = (ev.get('canonical') or {}).get('number')
            if c and c != n: cands.append(('event', c, ev.get('actor', {}) and (ev.get('actor') or {}).get('login')))
    for c in (d.get('comments') or {}).get('nodes', []):
        for m in RX.finditer(c.get('body') or ''):
            cands.append(('comment', int(m.group(1)), (c.get('author') or {}).get('login'), c.get('authorAssociation')))
    if d.get('stateReason') == 'DUPLICATE' and not cands:
        cands.append(('reason_only', None, None))
    if not cands: continue
    orig = next((c[1] for c in cands if c[1] and c[1] != n and c[1] in issues), None)
    if orig is None: continue
    o = issues[orig]
    if o['createdAt'] >= d['createdAt']: continue  # original must be filed first
    closer = None
    for ev in (o.get('timelineItems') or {}).get('nodes', []):
        if ev.get('__typename') == 'ClosedEvent' and ev.get('closer'):
            closer = ev['closer']
    pairs.append({'dup': n, 'orig': orig, 'dup_created': d['createdAt'], 'orig_created': o['createdAt'],
                  'orig_closed': o.get('closedAt'), 'orig_reason': o.get('stateReason'), 'orig_closer': closer,
                  'dup_closed': d.get('closedAt'), 'dup_reason': d.get('stateReason'), 'source': cands[0][0],
                  'solved_before': bool(o.get('closedAt') and o['closedAt'] < d['createdAt'] and o.get('stateReason') == 'COMPLETED'),
                  'dup_title': d['title'], 'orig_title': o['title']})
json.dump(pairs, open(out, 'w'), indent=1)
by = collections.Counter(p['dup_created'][:4] for p in pairs)
sb = collections.Counter(p['dup_created'][:4] for p in pairs if p['solved_before'])
iy = collections.Counter(d['createdAt'][:4] for d in issues.values())
print('issues', len(issues), 'pairs', len(pairs), 'solved_before', sum(p['solved_before'] for p in pairs))
for y in sorted(iy): print(y, 'issues', iy[y], 'pairs', by.get(y, 0), 'solved_before', sb.get(y, 0))

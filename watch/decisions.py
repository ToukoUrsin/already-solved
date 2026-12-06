#!/usr/bin/env python3
"""Maintainer duplicate decisions from fetched issues: the same strict rule as scripts/truth_all.py (a human closes the issue
and a human names the original, not hedged; or GitHub's marked-as-duplicate event by a human). The original must be an
earlier issue (lower number). Merges into a store so each run fetches only what changed.
usage: decisions.py <updates.jsonl> <store.jsonl> <out.json>"""
import json, re, sys
import os
src, store, out = sys.argv[1:4]
BOTS = {'yugabyte-ci', 'yb-agentk-dev', 'github-actions'}
isbot = lambda l: (not l) or l in BOTS or l.endswith('[bot]')
RX = re.compile(r'(?:duplicate|dup|dupe)\s+(?:of|to)\s+(?:issue\s+)?(?:https://github\.com/yugabyte/yugabyte-db/issues/|#)(\d+)', re.I)
HEDGE_BEFORE = re.compile(r"(\bnot\b|n't|\bis (this|it)\b|possibly|might be|maybe|could be|likely|looks like|i think|wrong)[^.\n]*$", re.I)
def decision(d):
    n = d['number']; tl = (d.get('timelineItems') or {}).get('nodes', [])
    human_closes = [e for e in tl if e.get('__typename') == 'ClosedEvent' and not isbot((e.get('actor') or {}).get('login'))]
    human_closers = {(e.get('actor') or {}).get('login') for e in human_closes}
    if d.get('state') != 'CLOSED' or not human_closers: return None
    stmt, named = [], []
    for c in (d.get('comments') or {}).get('nodes', []):
        a = (c.get('author') or {}).get('login'); b = c.get('body') or ''
        for m in RX.finditer(b):
            o = int(m.group(1)); named.append(o)
            if isbot(a): continue
            before = b[max(0, m.start() - 60):m.start()]; after = b[m.end():m.end() + 3]
            if HEDGE_BEFORE.search(before) or after.lstrip().startswith('?'): continue
            stmt.append((o, a in human_closers, c.get('createdAt'), a))
    for e in tl:
        if e.get('__typename') == 'MarkedAsDuplicateEvent':
            o = (e.get('canonical') or {}).get('number'); a = (e.get('actor') or {}).get('login')
            if o and o != n and not isbot(a): stmt.append((o, True, e.get('createdAt'), a))
    dupclose = [e for e in human_closes if e.get('stateReason') == 'DUPLICATE']
    if not stmt and dupclose and named: stmt = [(named[-1], True, dupclose[0].get('createdAt'), (dupclose[0].get('actor') or {}).get('login'))]
    if not stmt: return None
    stmt.sort(key=lambda x: (not x[1], x[2] or ''))
    o = stmt[0][0]
    if o >= n: return None
    at = min(s[2] for s in stmt if s[0] == o and s[2])
    who = [s[3] for s in stmt if s[0] == o and s[2] == at][0]
    return o, at, who
issues = {}
if os.path.exists(store):
    for line in open(store):
        i = json.loads(line); issues[i['n']] = i
for line in open(src):
    d = json.loads(line); r = decision(d); a = (d.get('author') or {}).get('login')
    issues[d['number']] = ({'n': d['number'], 'filed': d['createdAt'], 'title': d['title'], 'body': (d.get('body') or '')[:3000], 'url': d['url'],
                   'author': a, 'bot_filed': isbot(a), 'state': d['state'], 'state_reason': d.get('stateReason'), 'closed_at': d.get('closedAt'),
                   'dup_of': r[0] if r else None, 'decided_at': r[1] if r else None, 'decider': r[2] if r else None})
issues = sorted(issues.values(), key=lambda i: i['n'])
with open(store, 'w') as f:
    for i in issues: f.write(json.dumps(i) + '\n')
json.dump({'issues': issues}, open(out, 'w'))
print('issues', len(issues), 'decisions', sum(1 for i in issues if i['dup_of']))

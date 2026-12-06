#!/usr/bin/env python3
"""Per-issue truth and the dated maintainer decisions, from one tracker snapshot.
For every issue: who filed it, whether a human maintainer closed it as a duplicate (strict rule, same as strict_truth.py),
of which earlier issue, when that decision was made and by whom.
usage: truth_all.py <issues.jsonl> <out truth.json> <out learnings.json> [corpus_start=2025-04-01]"""
import json, re, sys
src, out, lout = sys.argv[1:4]
CORPUS_START = sys.argv[4] if len(sys.argv) > 4 else '2025-04-01'
BOTS = {'yugabyte-ci', 'yb-agentk-dev', 'github-actions'}
isbot = lambda l: (not l) or l in BOTS or l.endswith('[bot]')
RX = re.compile(r'(?:duplicate|dup|dupe)\s+(?:of|to)\s+(?:issue\s+)?(?:https://github\.com/yugabyte/yugabyte-db/issues/|#)(\d+)', re.I)
HEDGE_BEFORE = re.compile(r"(\bnot\b|n't|\bis (this|it)\b|possibly|might be|maybe|could be|likely|looks like|i think|wrong)[^.\n]*$", re.I)
issues = {}
for line in open(src):
    d = json.loads(line); issues[d['number']] = d
def decision(d):
    n = d['number']; tl = (d.get('timelineItems') or {}).get('nodes', [])
    closes = [e for e in tl if e.get('__typename') == 'ClosedEvent']
    human_closes = [e for e in closes if not isbot((e.get('actor') or {}).get('login'))]
    human_closers = {(e.get('actor') or {}).get('login') for e in human_closes}
    if d.get('state') != 'CLOSED' or not human_closers: return None
    stmt, named = [], []  # (orig, by_closer, at, who)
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
    if o not in issues or issues[o]['createdAt'] >= d['createdAt']: return None
    at = min(s[2] for s in stmt if s[0] == o and s[2])
    who = [s[3] for s in stmt if s[0] == o and s[2] == at][0]
    return o, at, who
truth = []
for n, d in issues.items():
    a = (d.get('author') or {}).get('login')
    r = decision(d)
    closer = None
    for e in (d.get('timelineItems') or {}).get('nodes', []):
        if e.get('__typename') == 'ClosedEvent' and e.get('closer'): closer = e['closer']
    truth.append({'n': n, 'filed': d['createdAt'], 'title': d['title'], 'author': a, 'assoc': d.get('authorAssociation'), 'bot_filed': isbot(a),
                  'closed_at': d.get('closedAt'), 'state_reason': d.get('stateReason'),
                  'closer': (closer or {}).get('__typename'), 'closer_number': (closer or {}).get('number'),
                  'dup_of': r[0] if r else None, 'decided_at': r[1] if r else None, 'decider': r[2] if r else None})
# clusters: issues joined by human duplicate decisions
parent = {}
def find(x):
    while parent.get(x, x) != x: x = parent[x]
    return x
for t in truth:
    if t['dup_of']:
        a, b = find(t['n']), find(t['dup_of'])
        if a != b: parent[a] = b
for t in truth: t['cluster'] = find(t['n'])
truth.sort(key=lambda t: t['filed'])
json.dump({'snapshot_max_filed': max(t['filed'] for t in truth), 'issues': truth}, open(out, 'w'))
byn = {t['n']: t for t in truth}
from importlib import util
learn = []
for t in truth:
    if not t['dup_of']: continue
    o = byn[t['dup_of']]
    learn.append({'dup': t['n'], 'orig': o['n'], 'dup_filed': t['filed'], 'orig_filed': o['filed'], 'decided_at': t['decided_at'], 'decider': t['decider'],
                  'dup_title': t['title'], 'orig_title': o['title']})
learn.sort(key=lambda x: x['decided_at'])
json.dump(learn, open(lout, 'w'))
print(json.dumps({'issues': len(truth), 'decisions': len(learn), 'decisions_since_corpus': sum(1 for x in learn if x['decided_at'] >= CORPUS_START),
                  'window_oct_nov_dups': sum(1 for t in truth if '2026-10' <= t['filed'][:7] <= '2026-11' and t['dup_of'])}))

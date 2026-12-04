#!/usr/bin/env python3
"""Strict ground truth: keep a repeat only when a human maintainer decided it.
A pair counts when the report was closed by a human AND either
  (a) a human comment says "duplicate of #N" as a statement (not a question, hedge or negation), or
  (b) a human closed it with reason DUPLICATE / marked it as duplicate, naming #N in the thread.
Bot comments alone (yugabyte-ci, yb-agentk-dev, *[bot]) never count. The original must be filed before the report.
usage: strict_truth.py <issues.jsonl> <eval.json> <out eval.strict.json> <out pairs.strict.json>"""
import json, re, sys, collections
src, evp, out, pout = sys.argv[1:5]
BOTS = {'yugabyte-ci', 'yb-agentk-dev', 'github-actions'}
isbot = lambda l: (not l) or l in BOTS or l.endswith('[bot]')
RX = re.compile(r'(?:duplicate|dup|dupe)\s+(?:of|to)\s+(?:issue\s+)?(?:https://github\.com/yugabyte/yugabyte-db/issues/|#)(\d+)', re.I)
HEDGE_BEFORE = re.compile(r"(\bnot\b|n't|\bis (this|it)\b|possibly|might be|maybe|could be|likely|looks like|i think|wrong)[^.\n]*$", re.I)
issues = {}
for line in open(src):
    d = json.loads(line); issues[d['number']] = d
def created(n): return issues[n]['createdAt'] if n in issues else None
def strict_orig(d):
    n = d['number']; closes = [e for e in (d.get('timelineItems') or {}).get('nodes', []) if e.get('__typename') == 'ClosedEvent']
    human_closers = {(e.get('actor') or {}).get('login') for e in closes if not isbot((e.get('actor') or {}).get('login'))}
    human_dup_close = any(e.get('stateReason') == 'DUPLICATE' and not isbot((e.get('actor') or {}).get('login')) for e in closes)
    marked = [((e.get('canonical') or {}).get('number'), (e.get('actor') or {}).get('login')) for e in (d.get('timelineItems') or {}).get('nodes', []) if e.get('__typename') == 'MarkedAsDuplicateEvent']
    if d.get('state') != 'CLOSED' or not human_closers: return None, 'not closed by a human'
    stmt, named = [], []
    for c in (d.get('comments') or {}).get('nodes', []):
        a = (c.get('author') or {}).get('login'); b = c.get('body') or ''
        for m in RX.finditer(b):
            o = int(m.group(1)); named.append(o)
            if isbot(a): continue
            before = b[max(0, m.start() - 60):m.start()]; after = b[m.end():m.end() + 3]
            if HEDGE_BEFORE.search(before) or after.lstrip().startswith('?'): continue
            stmt.append((o, a in human_closers))
    for o, a in marked:
        if o and o != n and not isbot(a): stmt.append((o, True))
    if not stmt and human_dup_close and named: stmt = [(named[-1], True)]
    if not stmt: return None, 'no human statement'
    stmt.sort(key=lambda x: not x[1]); o = stmt[0][0]
    if o not in issues or created(o) >= d['createdAt']: return None, 'original filed later or missing'
    return o, 'ok'
ev = json.load(open(evp))
pairs, keep, dropped = [], [], collections.Counter()
for q in ev['queries']:
    if q['kind'] != 'repeat': keep.append(q); continue
    o, why = strict_orig(issues[q['n']])
    if o is None or created(o) < ev['corpus_start']: dropped[why if o is None else 'original before corpus'] += 1; q['dropped'] = why; continue
    q['orig'] = o; keep.append(q)
# clusters over strict pairs of every issue in the dump, for the accept lists
parent = {}
def find(x):
    while parent.get(x, x) != x: x = parent[x]
    return x
allpairs = []
for n, d in issues.items():
    if not any(RX.search(c.get('body') or '') for c in (d.get('comments') or {}).get('nodes', [])) and d.get('stateReason') != 'DUPLICATE': continue
    o, why = strict_orig(d)
    if o is None: continue
    allpairs.append({'dup': n, 'orig': o, 'dup_created': d['createdAt'], 'orig_created': created(o), 'dup_author': (d.get('author') or {}).get('login')})
    a, b = find(n), find(o)
    if a != b: parent[a] = b
for q in keep:
    if q['kind'] != 'repeat': continue
    c = find(q['n'])
    q['accept'] = sorted(x for x, d in issues.items() if x != q['n'] and d['createdAt'] < q['filed'] and d['createdAt'] >= ev['corpus_start'] and find(x) == c)
    q['bot_filed'] = isbot((issues[q['n']].get('author') or {}).get('login'))
for q in keep:
    if q['kind'] == 'new': q['bot_filed'] = isbot((issues[q['n']].get('author') or {}).get('login'))
ev2 = {**ev, 'queries': keep, 'ground_truth': 'strict: human-decided duplicates only', 'dropped_repeats': dict(dropped),
       'positives': sum(q['kind'] == 'repeat' for q in keep), 'total_pairs_strict': len(allpairs)}
json.dump(ev2, open(out, 'w'), indent=1); json.dump(allpairs, open(pout, 'w'))
t = [q for q in keep if q.get('split') == 'test']
print(json.dumps({'dropped': dict(dropped), 'pairs_strict': len(allpairs), 'test_repeats': sum(q['kind']=='repeat' for q in t), 'test_new': sum(q['kind']=='new' for q in t), 'dev_repeats': sum(q['kind']=='repeat' and q['split']=='dev' for q in keep), 'test_repeat_bot': sum(q['kind']=='repeat' and q['bot_filed'] for q in t)}))

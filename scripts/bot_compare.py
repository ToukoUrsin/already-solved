#!/usr/bin/env python3
"""Head-to-head with Yugabyte's own duplicate-suggestion bot (yb-agentk-dev) on the same held-out repeats.
For each test-split report: did the bot comment at all, did it name the right original (any accepted issue), was it the first number it named.
usage: bot_compare.py <issues.jsonl> <eval.strict.json> <final-meko-all.jsonl>"""
import json, re, sys
src, evp = sys.argv[1:3]
ev = json.load(open(evp))
test = [q for q in ev['queries'] if q.get('split') == 'test']
want = {q['n'] for q in test}
iss = {}
for line in open(src):
    d = json.loads(line)
    if d['number'] in want: iss[d['number']] = d
NUM = re.compile(r'(?:issues/|#)(\d{4,6})')
commented = []
out = {'repeat': {'n': 0, 'commented': 0, 'named_right': 0, 'first_right': 0}, 'new': {'n': 0, 'commented': 0, 'named_any': 0}}
for q in test:
    d = iss.get(q['n']); k = q['kind']
    if not d: continue
    o = out[k]; o['n'] += 1
    bots = [c for c in (d.get('comments') or {}).get('nodes', []) if (c.get('author') or {}).get('login') == 'yb-agentk-dev']
    if not bots: continue
    o['commented'] += 1
    if k == 'repeat': commented.append(q['n'])
    nums = [int(x) for c in bots for x in NUM.findall(c.get('body') or '') if int(x) != q['n']]
    if k == 'repeat':
        acc = set(q.get('accept') or [])
        if acc & set(nums): o['named_right'] += 1
        if nums and nums[0] in acc: o['first_right'] += 1
    elif nums: o['named_any'] += 1
# the desk on the same reports the bot commented on (saved replay rows, rescored against the same truth)
acc = {q['n']: set(q.get('accept') or []) for q in test}
rows = {}
for line in open(sys.argv[3]):
    r = json.loads(line)
    if r.get('split') == 'test': rows[r['n']] = r
sub = [rows[n] for n in commented if n in rows]
out['desk_on_bot_subset'] = {'n': len(sub), 'first_right': sum(1 for r in sub if r['top'][:1] and r['top'][0] in acc[r['n']]), 'top5_right': sum(1 for r in sub if acc[r['n']] & set(r['top'][:5])), 'linked_right': sum(1 for r in sub if (r.get('verdict') or {}).get('match') in acc[r['n']] and (r.get('verdict') or {}).get('confidence', 0) >= 0.9)}
print(json.dumps(out))

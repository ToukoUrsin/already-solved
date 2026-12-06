#!/usr/bin/env python3
"""Score the as-if-live backfill: every issue in the window, every system on the same issues.
A committed link is correct when it names an issue in the same human-decided duplicate cluster (filed earlier);
wrong when the issue is a human-decided duplicate of something else; unconfirmed when maintainers never closed the issue as a duplicate.
usage: score_backfill.py <outdir with <system>.jsonl> <systems,comma> > score.json"""
import json, sys, random
d, systems = sys.argv[1], sys.argv[2].split(',')
rows = {s: {r['n']: r for r in map(json.loads, open(f'{d}/{s}.jsonl'))} for s in systems}
common = sorted(set.intersection(*[set(r) for r in rows.values()]))
def stats(rs):
    pos = [r for r in rs if r['positive']]; links = [r for r in rs if r['linked'] is not None]
    corr = sum(r['correct'] for r in links); wrong = sum(1 for r in links if r['positive'] and not r['correct'])
    unconf = sum(1 for r in links if not r['positive'])
    return {'issues': len(rs), 'positives': len(pos), 'links': len(links), 'correct': corr, 'wrong_on_dup': wrong, 'unconfirmed': unconf,
            'precision_strict': corr / len(links) if links else None, 'recall': corr / len(pos) if pos else None,
            'retrieved_top5': sum(1 for r in pos if 0 <= r['rank'] < 5), 'proposed_right': sum(1 for r in pos if r['proposed'] in r['accept']),
            'via_learning_correct': sum(1 for r in links if r['correct'] and r.get('via_learning')), 'via_learning_links': sum(1 for r in links if r.get('via_learning')),
            'tokens_avg': round(sum(r['tokens'] for r in rs) / len(rs)) if rs else 0}
random.seed(7)
def boot(f, B=2000):
    vals = []
    for _ in range(B):
        idx = [random.choice(common) for _ in common]
        v = f(idx)
        if v is not None: vals.append(v)
    vals.sort(); return [vals[int(0.025 * len(vals))], vals[int(0.975 * len(vals)) - 1]] if vals else None
def rec(s): return lambda idx: (lambda p: sum(rows[s][n]['correct'] for n in p) / len(p) if p else None)([n for n in idx if rows[s][n]['positive']])
def prec(s): return lambda idx: (lambda l: sum(rows[s][n]['correct'] for n in l) / len(l) if l else None)([n for n in idx if rows[s][n]['linked'] is not None])
out = {'window_issues': len(common), 'systems': {}}
for s in systems:
    st = stats([rows[s][n] for n in common]); st['recall_ci95'] = boot(rec(s)); st['precision_ci95'] = boot(prec(s)); out['systems'][s] = st
# paired differences in caught duplicates
for a, b in [('meko_l', 'bm25_l'), ('meko_l', 'meko'), ('bm25_l', 'bm25'), ('meko', 'bm25')]:
    if a in rows and b in rows:
        diff = lambda idx: (lambda p: (sum(rows[a][n]['correct'] for n in p) - sum(rows[b][n]['correct'] for n in p)) / len(p) if p else None)([n for n in idx if rows[a][n]['positive']])
        only_a = [n for n in common if rows[a][n]['correct'] and not rows[b][n]['correct']]; only_b = [n for n in common if rows[b][n]['correct'] and not rows[a][n]['correct']]
        out[f'{a}_vs_{b}'] = {'recall_diff_ci95': boot(diff), 'only_' + a: only_a, 'only_' + b: only_b}
print(json.dumps(out, indent=1))

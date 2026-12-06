#!/usr/bin/env python3
"""Backfill numbers for the site from saved runs only.
usage: backfill_numbers.py <outdir with <system>.jsonl> <systems,comma> <labels.jsonl> <truth.json> <queries.json> > backfill.json
labels.jsonl: blind pair labels {n, o, label: same|related|different, ...} from scripts/label_pairs.mjs (the labeler saw only the two texts)."""
import json, sys, math, statistics
d, systems, labp, truthp, qp = sys.argv[1], sys.argv[2].split(','), sys.argv[3], sys.argv[4], sys.argv[5]
LABEL = {'meko_l': 'Meko desk (memory + Learnings)', 'meko': 'Meko desk, Learnings off', 'bm25_l': 'Keyword search (BM25) + Learnings', 'bm25': 'Keyword search (BM25)'}
truth = {t['n']: t for t in json.load(open(truthp))['issues']}
queries = json.load(open(qp)); qn = {q['n']: q for q in queries}
labels = {}
for l in map(json.loads, open(labp)):
    labels[(l['n'], l['o'])] = l
rows = {s: {r['n']: r for r in map(json.loads, open(f'{d}/{s}.jsonl'))} for s in systems}
common = sorted(set.intersection(*[set(r) for r in rows.values()]))
def wilson(k, n):
    if not n: return None
    z = 1.96; p = k / n; den = 1 + z*z/n; c = p + z*z/(2*n); h = z*math.sqrt(p*(1-p)/n + z*z/(4*n*n))
    return [round((c-h)/den, 3), round((c+h)/den, 3)]
def hours(a, b): 
    from datetime import datetime
    f = lambda s: datetime.fromisoformat(s.replace('Z', '+00:00'))
    return (f(b) - f(a)).total_seconds() / 3600
pos_ns = [n for n in common if rows[systems[0]][n]['positive']]
mh = sorted(hours(qn[n]['filed'], truth[n]['decided_at']) for n in pos_ns if truth.get(n, {}).get('decided_at'))
q = lambda f: round(mh[min(len(mh)-1, int(len(mh)*f))], 1) if mh else None
out = {'window': {'from': qn[common[0]]['filed'][:10], 'to': qn[common[-1]]['filed'][:10]}, 'issues': len(common), 'positives': len(pos_ns),
       'maintainer_hours': {'n': len(mh), 'median': q(0.5), 'p25': q(0.25), 'p75': q(0.75)}, 'order': systems, 'systems': {}}
for s in systems:
    rs = [rows[s][n] for n in common]
    links = [r for r in rs if r['linked'] is not None]
    corr = [r for r in links if r['correct']]; wrong = [r for r in links if r['positive'] and not r['correct']]
    unconf = [r for r in links if not r['positive']]
    lab = {'same': 0, 'related': 0, 'different': 0, 'unlabeled': 0}
    for r in unconf: lab[labels.get((r['n'], r['linked']), {}).get('label', 'unlabeled')] += 1
    good = len(corr) + lab['same']; labeled_links = len(links) - lab['unlabeled']
    leads = [hours(qn[r['n']]['filed'], truth[r['n']]['decided_at']) for r in corr if truth.get(r['n'], {}).get('decided_at')]
    out['systems'][s] = {'label': LABEL.get(s, s), 'links': len(links), 'correct': len(corr), 'wrong_on_dup': len(wrong), 'unconfirmed': len(unconf),
        'judged_same': lab['same'], 'judged_related': lab['related'], 'judged_different': lab['different'], 'unlabeled': lab['unlabeled'],
        'precision_strict': round(len(corr)/len(links), 3) if links else None, 'precision_judged': round(good/labeled_links, 3) if labeled_links else None, 'precision_judged_ci95': wilson(good, labeled_links),
        'recall': round(len(corr)/len(pos_ns), 3) if pos_ns else None, 'recall_ci95': wilson(len(corr), len(pos_ns)),
        'caught': len(corr), 'retrieved_top5': sum(1 for n in pos_ns if 0 <= rows[s][n]['rank'] < 5),
        'via_learning_links': sum(1 for r in links if r.get('via_learning')), 'via_learning_correct': sum(1 for r in corr if r.get('via_learning')),
        'tokens_avg': round(sum(r.get('tokens', 0) for r in rs)/len(rs)) if rs else 0,
        'possible_only': (lambda ps: {'links': len(ps), 'correct': sum(1 for r in ps if r['possible'] in r['accept']), 'judged_same': sum(1 for r in ps if not r['positive'] and labels.get((r['n'], r['possible']), {}).get('label') == 'same'), 'judged_related': sum(1 for r in ps if not r['positive'] and labels.get((r['n'], r['possible']), {}).get('label') == 'related')})([r for r in rs if r.get('possible') is not None and r['linked'] is None]),
        'lead_hours_median': round(statistics.median(leads), 1) if leads else None, 'lead_n': len(leads)}
# labeler check against maintainers: pairs maintainers confirmed / rejected
conf_pairs = {(r['n'], r['linked']) for s in systems for r in rows[s].values() if r['linked'] is not None and r['correct']}
wrong_pairs = {(r['n'], r['linked']) for s in systems for r in rows[s].values() if r['linked'] is not None and r['positive'] and not r['correct']}
lc = [labels[p]['label'] for p in conf_pairs if p in labels]; lw = [labels[p]['label'] for p in wrong_pairs if p in labels]
out['labeler'] = {'model': next(iter(labels.values()), {}).get('model'), 'maintainer_confirmed': len(lc), 'confirmed_judged_same': lc.count('same'), 'maintainer_wrong': len(lw), 'wrong_judged_same': lw.count('same')}
out['paired'] = {}
for a, b in [('meko_l', 'bm25_l'), ('meko', 'bm25'), ('meko_l', 'meko')]:
    if a in rows and b in rows:
        out['paired'][a + '_vs_' + b] = {'only_a': [n for n in common if rows[a][n]['correct'] and not rows[b][n]['correct']], 'only_b': [n for n in common if rows[b][n]['correct'] and not rows[a][n]['correct']]}
print(json.dumps(out, indent=1))

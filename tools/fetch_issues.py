#!/usr/bin/env python3
# Fetch every issue of a GitHub repo with comments + duplicate/close timeline events via GraphQL. Resumable.
import json, os, subprocess, sys, time
OWNER, NAME = sys.argv[1].split('/')
OUT = sys.argv[2]
Q = '''query($owner:String!,$name:String!,$cursor:String){ repository(owner:$owner,name:$name){ issues(first:40, after:$cursor, orderBy:{field:CREATED_AT,direction:ASC}){ pageInfo{hasNextPage endCursor}
 nodes{ number title body createdAt closedAt state stateReason url author{login} authorAssociation labels(first:15){nodes{name}}
  comments(first:25){ totalCount nodes{ author{login} authorAssociation createdAt body } }
  timelineItems(first:30, itemTypes:[MARKED_AS_DUPLICATE_EVENT, CLOSED_EVENT, CROSS_REFERENCED_EVENT]){ nodes{ __typename
   ... on MarkedAsDuplicateEvent{ createdAt actor{login} canonical{ ... on Issue{number} ... on PullRequest{number} } }
   ... on ClosedEvent{ createdAt actor{login} stateReason closer{ __typename ... on PullRequest{number title mergedAt} ... on Commit{oid messageHeadline} } }
   ... on CrossReferencedEvent{ createdAt source{ __typename ... on PullRequest{number title mergedAt} ... on Issue{number title} } }
  } } } } } rateLimit{remaining resetAt} }'''
state = OUT + '.cursor'
cursor = open(state).read().strip() if os.path.exists(state) else None
n = 0
with open(OUT, 'a') as f:
    while True:
        args = ['gh','api','graphql','-f','query='+Q,'-F','owner='+OWNER,'-F','name='+NAME]
        if cursor: args += ['-f','cursor='+cursor]
        for attempt in range(8):
            p = subprocess.run(args, capture_output=True, text=True)
            if p.returncode == 0:
                try:
                    d = json.loads(p.stdout); iss = d['data']['repository']['issues']; break
                except Exception as e:
                    pass
            time.sleep(10 * (attempt + 1))
        else:
            print('FAILED', p.stderr[:500]); sys.exit(1)
        for node in iss['nodes']:
            f.write(json.dumps(node) + '\n'); n += 1
        f.flush()
        cursor = iss['pageInfo']['endCursor']
        open(state,'w').write(cursor or '')
        rl = d['data']['rateLimit']
        if n % 2000 < 40: print(n, rl, flush=True)
        if rl['remaining'] < 100:
            time.sleep(600)
        if not iss['pageInfo']['hasNextPage']: break
print('DONE', n)

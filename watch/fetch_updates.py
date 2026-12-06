#!/usr/bin/env python3
"""Fetch every yugabyte-db issue updated since a date (new issues and old ones that got a decision), with comments and
close / marked-as-duplicate events, via GitHub GraphQL. usage: fetch_updates.py <owner/name> <since ISO> <out.jsonl>"""
import json, subprocess, sys, time
OWNER, NAME = sys.argv[1].split('/'); SINCE = sys.argv[2]; OUT = sys.argv[3]
Q = '''query($owner:String!,$name:String!,$since:DateTime!,$cursor:String){ repository(owner:$owner,name:$name){ issues(first:40, after:$cursor, filterBy:{since:$since}, orderBy:{field:CREATED_AT,direction:ASC}){ pageInfo{hasNextPage endCursor}
 nodes{ number title body createdAt closedAt updatedAt state stateReason url author{login} authorAssociation
  comments(first:25){ nodes{ author{login} createdAt body } }
  timelineItems(first:30, itemTypes:[MARKED_AS_DUPLICATE_EVENT, CLOSED_EVENT]){ nodes{ __typename
   ... on MarkedAsDuplicateEvent{ createdAt actor{login} canonical{ ... on Issue{number title createdAt} } }
   ... on ClosedEvent{ createdAt actor{login} stateReason }
  } } } } } rateLimit{remaining resetAt} }'''
cursor, n = None, 0
with open(OUT, 'w') as f:
    while True:
        args = ['gh', 'api', 'graphql', '-f', 'query=' + Q, '-F', 'owner=' + OWNER, '-F', 'name=' + NAME, '-f', 'since=' + SINCE]
        if cursor: args += ['-f', 'cursor=' + cursor]
        for attempt in range(6):
            p = subprocess.run(args, capture_output=True, text=True)
            if p.returncode == 0:
                try: d = json.loads(p.stdout); iss = d['data']['repository']['issues']; break
                except Exception: pass
            time.sleep(10 * (attempt + 1))
        else:
            print('FAILED', p.stderr[:500]); sys.exit(1)
        for node in iss['nodes']: f.write(json.dumps(node) + '\n'); n += 1
        cursor = iss['pageInfo']['endCursor']
        if not iss['pageInfo']['hasNextPage']: break
print('fetched', n, d['data']['rateLimit'])

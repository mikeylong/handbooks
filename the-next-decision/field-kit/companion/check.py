"""The Next Decision v2.0.0. Reproduce the paper exercise. Python 3.9+, no dependencies.

Run in an empty directory with python3 check.py. Writes one trial summary per
rule set and deployment to fixed-posts.csv and the key turns to turns.csv.
All times in the solver are integer tenths of a second. No human play data.
"""
import csv
import itertools as it
from pathlib import Path

TRIP = {'D': 14, 'S': 19}
# Ordered by tie priority. The end of an interval belongs to shelter.
VIEW = {'Window': ('S', 4, 8), 'Crates': ('D', 2, 9),
        'Roof': ('D', 3, 14), 'Landing': ('S', 15, 19),
        'Away': ('-', 0, 0)}

def resolve(panel, routes, starts, posts, delay, recovery):
    arrival = [t + TRIP[r] for r,t in zip(routes,starts)]
    up = {0,1}
    next_shot = [0,0]
    log = []
    for t in range(min(starts),71):
        for i in sorted(up):
            if arrival[i] == t:
                up.remove(i)
                log.append((t, i+1, 'Fork'))
        for g in sorted(range(2), key=lambda i: list(VIEW).index(posts[i])):
            post = posts[g]
            if t < next_shot[g] or (post == 'Window' and panel == 'Full'):
                continue
            route,lo,hi = VIEW[post]
            visible = [i for i in up if routes[i] == route and
                       starts[i]+lo+delay <= t < starts[i]+hi]
            if visible:
                hit = min(visible, key=lambda i: (arrival[i],i))
                up.remove(hit)
                log.append((t, hit+1, post))
                next_shot[g] = t + recovery
        if not up:
            break
    return any(event[2]=='Fork' for event in log),log

def openings(gap):
    # Different routes can start together. A simultaneous split counts once.
    options = [(t,r) for r in TRIP for t in range(49,71-TRIP[r])]
    for (t,a),(u,b) in sorted(it.combinations(sorted(options),2)):
        if a!=b or u-t>=gap:
            yield a+b,(t,u)

def tests():
    for panel,gap,d,rec in it.product(['Full','High'],[1,2],[0,1,2],[4,5,6,7]):
        for posts in it.combinations_with_replacement(VIEW,2):
            results = [(r,t,resolve(panel,r,t,posts,d,rec)[0]) for r,t in openings(gap)]
            east = [(r,t) for r,t,win in results if win]
            sample = '' if not east else f'{east[0][0]} at {east[0][1][0]/10:.1f} and {east[0][1][1]/10:.1f}'
            yield [panel,gap/10,d/10,rec/10,*posts,len(results),len(east),sample]

def example_turns():
    for panel in ['Full','High']:
        for positions in [('Roof','Landing'),('Roof','Window'),('Window','Landing'),('Landing','Landing')]:
            for routes,times,delay,recovery in [
                ('SS',(49,51),0,5),('SS',(49,51),1,5),('SS',(49,50),0,5),
                ('SS',(49,51),0,6),('DS',(49,51),1,5),('DD',(49,51),1,5)]:
                east,events=resolve(panel,routes,times,positions,delay,recovery)
                timeline=' / '.join(f'{t/10:.1f} runner {i} {p}' for t,i,p in events)
                yield [panel,*positions,routes,times[0]/10,times[1]/10,delay/10,recovery/10,timeline,'East' if east else 'West']

def main():
    cases = list(tests())
    assert len(cases)==720
    for name, header, rows in [
        ('fixed-posts.csv','screen,min_same_route_gap_s,delay_s,recovery_s,guard_a,guard_b,legal_openings,east_scores,first_scoring_example',cases),
        ('turns.csv','screen,guard_a,guard_b,routes,start_a_s,start_b_s,delay_s,recovery_s,events,winner',example_turns())]:
        with Path(name).open('w',newline='',encoding='utf-8') as out:
            writer=csv.writer(out)
            writer.writerow(header.split(','))
            writer.writerows(rows)
    print(sum(r[6] for r in cases),'opening and defense combinations. No observed matches.')
    for r in cases:
        if r[1]==.2 and r[2] in [0,.1] and r[3]==.5 and not r[7]:
            print(r[:7], 'West stops every opening')
if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Regress quantitative bounds, zero-based bars, semantics and neutral themes."""
from copy import deepcopy
from quantitative_charts import validate,scene,html
base={'id':'fixture','layout':'quantitative','title':'Example','width':360,'height':240,'textEquivalent':'Complete accessible values.','sourceNote':'Synthetic test.'}
fixtures=[dict(base,kind='bars',rows=[{'label':'A','value':100},{'label':'B','value':75}],max=1500),dict(base,kind='budget',segments=[{'label':'A','value':16000},{'label':'B','value':30600},{'label':'C','value':31200}],max=86000,lowerCap=72000),dict(base,kind='timeline',rows=[{'label':'Start','start':1,'end':2}]),dict(base,kind='trial-matrix',values=[[0,0]+[1]*13,[0]+[1]*14,[0]+[1]*14]),dict(base,kind='line',xDomain=[50,100],yDomain=[0,24],points=[[50,22.86],[75,14.33],[88,12],[100,10.43]],markers=[[75,14.33],[88,12],[100,10.43]])]
for d in fixtures:
 validate(d);assert scene(d).ops
 markup=html(d);assert 'data-text-equivalent="Complete accessible values."' in markup
 assert 'min-width:540px' in markup and 'var(--ink)' in markup and '#fff' not in markup
 assert markup.count('<svg')==1 and '<text' in markup
without_note=deepcopy(fixtures[0]);without_note.pop('sourceNote');assert 'chart-source' not in html(without_note)
assert 'Synthetic test.' in html(fixtures[0])
bad=deepcopy(fixtures[0]);bad['rows'][0]['value']=-1
try:validate(bad);raise AssertionError('Negative bar accepted')
except ValueError:pass
bad=deepcopy(fixtures[-1]);bad['points'][0][1]=25
try:validate(bad);raise AssertionError('Out-of-domain point accepted')
except ValueError:pass
bad=deepcopy(fixtures[2]);bad['rows'][0]['end']=11
try:validate(bad);raise AssertionError('Out-of-schedule milestone accepted')
except ValueError:pass
assert sum(sum(r) for r in fixtures[3]['values'])==41
print('PASS chart bounds, neutral themes, accessible values, invalid inputs and 41/45 matrix arithmetic')

# Irregular intervals use the same scale across rows and both output devices.
plan = dict(base, kind='schematic', nodes=[
    {'id':'a', 'label':'Assembly', 'x':10, 'y':38},
    {'id':'b', 'label':'Dispatch', 'x':210, 'y':38}],
    edges=[{'from':'a','to':'b','points':[[75,35],[200,35]],'dashed':True}],
    scale={'left':20,'right':320,'top':75,'maximum':3,'step':.1,'ticks':[0,1,2,3],
           'guides':[{'value':1,'to':170}],
           'rows':[{'y':105,'height':14,'spans':[[0,1,'paper'],[1,1.2,'hatch']]},
                   {'y':150,'height':14,'spans':[[0,1,'shade'],[1,3,'ink']]}]},
    marks=[{'dot':[65,35,3]},{'rect':[80,200,20,10],'fill':'paper'},{'path':[[1,1],[4,4]]}])
ops = scene(plan).ops
for left,top,width in [(20,105,100),(120,105,20),(20,150,100),(120,150,200)]:
    assert any(op[0]=='rect' and op[1:3]==(left,top) and abs(op[3]-width)<.001 for op in ops)
markup = html(plan)
assert 'data-markdown-graph=' in markup and 'role="region"' in markup
assert 'min-width:576px' in markup and 'stroke-dasharray=' in markup and 'var(--ink)' in markup
for break_plan in [
    lambda x:x['nodes'][0].update(label=''),
    lambda x:x['edges'][0].update(to='absent'),
    lambda x:x['marks'][0].update(dot=[359,35,3]),
    lambda x:x['scale'].update(step=0),
    lambda x:x['scale']['rows'][0].update(spans=[[0,4,'ink']]),
    lambda x:x['scale']['rows'][1].update(spans=[[0,2,'shade'],[1,3,'ink']])]:
    invalid=deepcopy(plan)
    break_plan(invalid)
    try:validate(invalid)
    except ValueError:pass
    else:raise AssertionError('Invalid schematic accepted')
print('PASS aligned interval widths, accessible labelled plan, edge and bound checks')
from quantitative_charts import _portable_strips
plan['scale']['portable']={'rows':['a','b'],'legend':{
    'paper':['.','a'],'shade':['-','a'],'hatch':['x','b'],'ink':['=','b']}}
strips=_portable_strips(plan).splitlines()
assert strips[1].endswith('.'*10+'xx') and strips[2].endswith('-'*10+'='*20)
assert strips[1].index('x')==strips[2].index('=')==strips[0].index('1')
assert '..........xx' in html(plan)
plan['scale']['rows'][0]['spans'][1][1]=1.25
try:html(plan)
except ValueError:pass
else:raise AssertionError('Fractional interval silently rounded')
print('PASS equal-scale text strips and fractional tick rejection')

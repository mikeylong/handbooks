"""Export the full manuscript, including unique print, reader and exercise copy."""
from pathlib import Path
import json,re,sys
root=Path(__file__).resolve().parents[1]
def load(p):return json.loads((root/p).read_text())
m=load('source/manuscript.json')
config=load('source/reader-config.json')
ledger=load('source/changes.json')
def emit(key,s):
 s=re.sub(r'\[([^\]]+)\]\([^)]+\)',r'\1',s)
 s=' '.join(s.replace('**','').replace('`','').split())
 if s:print(str(key)+'\t'+s)
for k in ('title','subtitle','author'):emit(k,m[k])
emit('version','December 21, 2026 · Version 2.0.0')
emit('chrome',config['searchPlaceholder'])
emit('navigation','All handbooks · Explore the handbook · Search · Contents · Appearance · System · Light · Dark')
emit('actions','Skip to handbook · Close contents · Search the handbook · Close search · Read the handbook')
emit('formats','Download · Markdown edition · Plain text for tools and reuse · Daytime version · For printing · Late night version · For dark reading')
for i,s in enumerate(m['sections'],1):
 p=str(i)+'.'
 if i==2:emit('toc','Contents')
 if 'chapter' in s:emit(p+'marker',f"Chapter {s['chapter']:02d}")
 emit(p+'title',s['title'])
 for j,b in enumerate(s['body']):
  loc=p+str(j)
  if isinstance(b,str):emit(loc,b)
  elif 'table' in b:
   for k,row in enumerate(b['table']):emit(loc+'.row'+str(k),' | '.join(row).strip(' |'))
  else:
   d=load('source/diagrams/'+b['diagram']+'.json')
   emit(loc+'.title',d['title'])
   emit(loc+'.pan','Scroll horizontally on a narrow screen.')
   for node in d['nodes']:emit(loc+'.'+node['id'],node['label'])
   emit(loc+'.scale',' · '.join(map(str,d.get('scale',{}).get('ticks',[]))))
   emit(loc+'.alt',d['textEquivalent'])
  if j==0 and 'chapter' in s:emit(p+'art',config['chapterAlt'][str(s['chapter'])])
 if s['id']=='companion-and-sources':
  for r in m['sources']:emit(r['id'],r['label'])
 if s['id']=='index-of-terms':
  for e in load('source/index-terms.json')['entries']:emit('term',e['term'])
 if s['id']=='changelog':
  emit('change.intro',ledger['summary'])
  for ch in ledger['changes']:
   for field in ('category','text','rationale'):emit(ch['id']+'.'+field,ch[field])
   emit(ch['id']+'.links',' · '.join(ch['labels']))
for f in sorted((root/'field-kit').rglob('*.md'),reverse=True):
 for n,line in enumerate(f.read_text().splitlines(),1):
  if line.startswith('| ---') or line.startswith('```'):continue
  emit(f.name+'#'+str(n),line.strip('# |*'))

"""Export this handbook's authored prose in reading order for the shared editorial gate."""
import ast
from datetime import date
import json
from pathlib import Path
import sys

root = Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[1])
def read(name):
    return json.loads((root/name).read_text())

book = read('source/manuscript.json')
cfg = read('pdf-config.json')
options = read('source/reader-config.json')
sources = {row['id']:row for row in read('evidence/sources.json')['sources']}
adapter = (root/'source/build_handbook.py').read_text()
literals = [node.value for node in ast.walk(ast.parse(adapter)) if isinstance(node,ast.Constant) and isinstance(node.value,str)]

def emit(loc, text):
    assert text.strip() and '\n' not in text and '\t' not in text, (loc, text)
    print(loc, text, sep='\t')

def tables(loc, table):
    for number,row in enumerate(table['table'],1):
        emit(f'{loc}.row{number}', ' | '.join(row))

def fixed(loc, start):
    value, = {s for s in literals if s.startswith(start)}
    emit('adapter.'+loc, value)

def diagram(name):
    d=read('source/diagrams/'+name+'.json')
    emit(name+'.title',d['title'])
    for n in d['nodes']:
        emit(name+'.'+n['id'],n['label']+' | '+n['detail'])
    emit(name+'.alternative',d['textEquivalent'])

for key in ['title','subtitle']:
    emit(key,book[key])
fixed('author','Michael Long')
emit('date',date.fromisoformat(cfg['date']).strftime('%B %d, %Y')+' · Version '+cfg['version'])
emit('reader.search', options['searchPlaceholder'])
emit('introTitle',book['introTitle'])
for i,s in enumerate(book['intro'],1):emit('intro.'+str(i),s)
fixed('contents','Contents')
fixed('directory','Field directory')
emit('fieldIntro',book['fieldIntro'])
tables('directory',book['directory'])
emit('fieldEnd',book['fieldEnd'])
for i,c in enumerate(book['chapters'],1):
    emit(f'chapter{i}',c['title'])
    emit(f'deck{i}',c['deck'])
    emit(f'chapter{i}.alt',options['chapterAlt'][str(i)])
    for sec in c['sections']:
        key=sec['key']
        emit(key,sec['title'])
        for j,part in enumerate(sec['body'],1):
            loc=f'{key}.body{j}'
            if isinstance(part,str):
                emit(loc,part.removeprefix('### '))
            elif 'table' in part:
                tables(loc,part)
            else:
                diagram(part['diagram'])
fixed('sheet','Playtest sheet')
fixed('instruction','A. Record')
fixed('worksheet','Make one copy')
fixed('session','Session record')
for i,s in enumerate(book['worksheet'],1):emit(f'worksheet.{i}',s)
fixed('notes','Notes and sources')
for i,s in enumerate(book['notes'],1):emit(f'notes.{i}',s)
fixed('studio','Studio and publisher')
for key,row in sources.items():
    if key.startswith('S'):
        emit(key,f"{row['publisher']} · {row['title']} ({row['published'].split('-')[0]})")
for group in (['H66mEqt0z_E','6QcHKiasE-I'],['Gnyq2kb39V0','uwSNHiQ5Q28','QzSU65yK8P0','7JVru3lb7-0']):
    fixed(group[0]+'.group','Plans and prototypes' if len(group)==2 else 'Events, stakes')
    for key in group:
        row=sources[key]
        emit(key,row['title']+' · '+row['published'])
        for p in row['passages']:emit(p['id'],p['start']+' · '+p['topic'])
fixed('index','Index of terms')
fixed('legend','Each number')
for i,e in enumerate(read('source/index-terms.json')['entries'],1):
    emit(f'term.{i}',e['term'])

"""The Next Decision. Page order and content for the shared story renderer."""
from pathlib import Path
from html import escape
import json, os, re
from datetime import date

ROOT = Path(__file__).resolve().parents[1]
def load(path):
    return json.loads((ROOT / path).read_text())

cfg = load('pdf-config.json')
os.environ.setdefault('HANDBOOK_BOOK_ROOT', str(ROOT))
os.environ.setdefault('HANDBOOK_PDF_CONFIG', json.dumps(cfg))
from reportlab_layout import (P, H1, SMALL, SERIF, COVER_TITLE, COVER_DECK, COVER_CREDIT,
    DECK, BODY_TIGHT, GuideDocTemplate, TwoColumnTOC, TOC_TITLE, ChapterIllustration,
    SetNextRunningHead, PageBreak, Spacer, heading, mm, data_table, module_start,
    worksheet, numbered_steps, pdf_source_note)
from concept_diagrams import ConceptDiagram
from term_index import TermIndex, bind_index_targets

def block(item):
    if isinstance(item, str):
        if item.startswith('### '):
            return heading(escape(item[4:]), 3)
        return P(re.sub(r' (?=\[[SV]\d+\])','&#160;',escape(item, quote=False)))
    if 'diagram' in item:
        return ConceptDiagram(ROOT, item['diagram'])
    return data_table([[escape(c) for c in row] for row in item['table']],item['widths'])

def notes(sources, reader):
    def cite(key, url, title):
        if reader:
            return P(f'<b>[{key}]</b> <link href="{escape(url)}">{escape(title)}</link>',BODY_TIGHT)
        return pdf_source_note(key,url,title)
    yield heading('Studio and publisher records',3)
    for src in sources:
        if 'passages' in src:
            continue
        yield cite(src['id'],src['url'],f"{src['publisher']} · {src['title']} ({src['published'].split('-')[0]})")
        yield Spacer(1,3)
    for group, ids in enumerate([['H66mEqt0z_E','6QcHKiasE-I'],['Gnyq2kb39V0','uwSNHiQ5Q28','QzSU65yK8P0','7JVru3lb7-0']]):
        yield PageBreak()
        yield heading(['Plans and prototypes','Events, stakes and spectators'][group])
        for code in ids:
            s=next(x for x in sources if x['id']==code)
            yield heading(escape(s['title'])+' · '+s['published'],3)
            for clip in s['passages']:
                yield cite(clip['id'],clip['source_url'],clip['start']+' · '+clip['topic'])
                yield Spacer(1,1.5)

def build_story(reader=False):
    m=load('source/manuscript.json')
    label=date.fromisoformat(cfg['date']).strftime('%B %d, %Y')
    story=[Spacer(1,17*mm),P('The Next<br/>Decision',COVER_TITLE),
           P(m['subtitle'],COVER_DECK.clone('CoverDeck',handbookHeading=True)),
           Spacer(1,35*mm),P('Michael Long',COVER_CREDIT),P(f"{label} · Version {cfg['version']}",COVER_CREDIT),
           PageBreak(),P(m['introTitle'],H1),P(escape(m['intro'][0]),DECK),
           *map(block,m['intro'][1:]),PageBreak(),P('Contents',TOC_TITLE),TwoColumnTOC(),
           PageBreak(),P('Field directory',H1),block(m['fieldIntro']),block(m['directory']),Spacer(1,10),block(m['fieldEnd'])]
    for i,c in enumerate(m['chapters'],1):
        opener=module_start(str(i),c['title'],c['deck'])
        for part in opener:
            if isinstance(part,ChapterIllustration):
                part.height=245
        story.extend(opener)
        for j,s in enumerate(c['sections']):
            if j:
                story.append(PageBreak())
            story.append(heading(s['key']+' '+escape(s['title'])))
            story.extend(map(block,s['body']))
    story.extend([SetNextRunningHead('Playtest sheet'),PageBreak(),P('Playtest sheet',H1),
                  heading('A. Record one hypothesis'),P('Make one copy per hypothesis. Record each round on a separate line, including ties and rounds with no contact.')])
    if reader:
        story.extend([heading('Session record',3),numbered_steps(m['worksheet'])])
    else:
        story.extend(worksheet('Session record',[(s,1) for s in m['worksheet']]))
    story.extend([SetNextRunningHead('Notes and sources'),PageBreak(),P('Notes and sources',H1)])
    story.extend(P(escape(s),BODY_TIGHT) for s in m['notes'])
    story.extend(notes(load('evidence/sources.json')['sources'],reader))
    story.extend([SetNextRunningHead('Index of terms'),PageBreak(),P('Index of terms',H1),
                  P('Each number links to the section on that printed page.',SMALL),TermIndex(ROOT)])
    return story

def build_reader_story():
    story=build_story(reader=True)
    bind_index_targets(story)
    for p in story:
        if hasattr(p,'_index_section_title'):
            p.text=escape(p._index_section_title,quote=False)
    return story

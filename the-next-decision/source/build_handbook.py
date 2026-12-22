"""Handbook-specific sequence, measured spreads and destinations for The Next Decision."""
import os,json,re
from pathlib import Path
from html import escape
from datetime import date
ROOT=Path(__file__).resolve().parents[1]
def load(rel):
    return json.loads((ROOT/rel).read_text())
cfg=json.loads(os.environ['HANDBOOK_PDF_CONFIG']) if 'HANDBOOK_PDF_CONFIG' in os.environ else load('pdf-config.json')
os.environ.setdefault('HANDBOOK_BOOK_ROOT',str(ROOT))
os.environ.setdefault('HANDBOOK_PDF_CONFIG',json.dumps(cfg))
from reportlab_layout import (P,H1,H2,H3,DECK,BODY,BODY_TIGHT,SMALL,SERIF,
    COVER_TITLE,COVER_DECK,COVER_CREDIT,GuideDocTemplate,TOC_TITLE,TwoColumnTOC,
    ChapterIllustration,SetNextRunningHead,PageBreak,Spacer,mm,module_start,
    NextPageTemplate,StartLogicalNumbering,data_table)
from reportlab.platypus import TableStyle
from term_index import TermIndex
from concept_diagrams import ConceptDiagram

def build_story(reader=False):
    m=load('source/manuscript.json')
    sections=m['sections']
    def target(s):
        return 'index-section-'+s['key'].replace('.','-')
    ids={s['id']:('section-'+str(i) if reader else target(s)) for i,s in enumerate(sections,1)}
    def fmt(s):
        def link(hit):
            label,url=hit.groups()
            if url.startswith('#'):url='#'+ids[url[1:]]
            if not reader:label='<u>'+label+'</u>'
            return f'<link href="{url}">{label}</link>'
        return re.sub(r'\[([^\]]+)\]\(([^)]+)\)',link,escape(s,quote=False)).replace('\n','<br/>')
    def title(s,flow=None):
        flow=flow or P(escape(s['title'],quote=False),H1 if s['level']==1 else H2)
        flow._index_section_key=s['key']
        flow._index_section_title=getattr(flow,'_toc_title',flow.getPlainText())
        flow._index_section_anchor=target(s)
        return flow
    def block(b,style=BODY):
        if isinstance(b,str):return P(fmt(b),style)
        if 'diagram' in b:return ConceptDiagram(ROOT,b['diagram'])
        cells=b['table']
        t=data_table([[fmt(c) for c in row] for row in cells],b['widths'])
        if reader and len(cells[0])==2 and cells[0][0] not in ('Seconds','Opening run'):
            t.reader_compact=True
        if not reader and cells[0][1] in ('Notes','Your notes'):
            pad=15 if cells[0][1]=='Your notes' else (21 if cells[0][0]=="Before play" else 9)
            t.setStyle(TableStyle([('TOPPADDING',(0,1),(-1,-1),pad),('BOTTOMPADDING',(0,1),(-1,-1),pad)]))
        return t
    label=date.fromisoformat(cfg['date']).strftime('%B %d, %Y')
    out=[Spacer(1,17*mm),P('The Next<br/>Decision',COVER_TITLE),
         P(m['subtitle'],COVER_DECK.clone('CoverDeck',handbookHeading=True)),
         Spacer(1,35*mm),P(m['author'],COVER_CREDIT),P(f"{label} · Version {cfg['version']}",COVER_CREDIT)]
    for i,s in enumerate(sections,1):
        body=s['body']
        if i==56 and not reader and not cfg.get('includeChangelog'):continue
        if i==2:out.extend([PageBreak(),P('Contents',TOC_TITLE),TwoColumnTOC()])
        if 'chapter' in s:
            parts=module_start(str(s['chapter']),s['title'][3:],fmt(body[0]))
            for k,p in enumerate(parts):
                if getattr(getattr(p,'style',None),'name','')=='ChapterDeck':
                    parts[k]=P(p.text,p.style.clone('ChapterDeck',handbookHeading=True))
                if isinstance(p,ChapterIllustration):p.height=245
                if getattr(p,'style',None) is H1 or getattr(getattr(p,'style',None),'name','')=='H1':title(s,p)
            out.extend(parts);body=body[1:]
        else:
            if s['level']==1:
                out.extend([SetNextRunningHead(s['title']),PageBreak()])
            elif i in [6,11,12,13,16,17,20,22,23,24,25,28,29,30,31,32,33,37,39,41,43,45,47,49,51,53]:
                out.append(PageBreak())
            out.append(title(s))
        for j,b in enumerate(body):
            if i==2 and j==1 and not reader:
                rows=b['table']
                out.extend([block(dict(b,table=rows[:15])),PageBreak(),block(dict(b,table=[rows[0]]+rows[15:]))])
                continue
            if (i==27 and j==3) or (i==13 and j==7):out.append(PageBreak())
            if i==52 and j==2:out.append(PageBreak())
            if j and isinstance(body[j-1],dict) and 'table' in body[j-1]:out.append(Spacer(1,8))
            style=DECK if i==1 and j==0 else BODY_TIGHT if (34<=i<=51 or i==3 or (isinstance(b,str) and b.startswith('[') and '](#' in b)) else SMALL if i==55 else BODY
            if b=='[Field directory](#field-directory)':style=SMALL
            out.append(block(b,style))
        if i==54:
            out.append(Spacer(1,7))
            for r in m['sources']:out.append(block('['+r['label']+']('+r['url']+')',BODY_TIGHT))
        if i==55:out.append(TermIndex(ROOT))
        if i==56:
            ledger=load('source/changes.json')
            out.append(block(ledger['summary'],DECK))
            for c in ledger['changes']:
                out.append(P('<b>'+c['category']+'</b>',SMALL))
                out.append(block(c['text']+' '+c['rationale'],BODY_TIGHT))
                out.append(block(' · '.join('['+a+']('+b+')' for a,b in zip(c['labels'],c['sources'])),SMALL))
                out.append(Spacer(1,8))
    return out

def build_reader_story():
    return build_story(reader=True)

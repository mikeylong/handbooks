"""Book-owned story, rendered by the collection's shared PDF and reader runtimes."""
import json
import os
from datetime import date
from html import escape
from pathlib import Path

BOOK = Path(__file__).resolve().parents[1]
CONFIG = json.loads((BOOK / "pdf-config.json").read_text())
os.environ.setdefault("HANDBOOK_BOOK_ROOT", str(BOOK))
os.environ.setdefault("HANDBOOK_PDF_CONFIG", json.dumps(CONFIG))

from reportlab.platypus import CondPageBreak
from reportlab_layout import (
    BODY_TIGHT, CHAPTER_DECK, CONTENT_W, COVER_CREDIT, COVER_DECK, COVER_TITLE,
    DECK, H1, SERIF, SMALL, TOC_TITLE, ChapterIllustration, GuideDocTemplate,
    KeepTogether, P, PageBreak, SetNextRunningHead, Spacer, TwoColumnTOC,
    data_table, heading, mm, module_start, numbered_steps, pdf_source_note, worksheet
)
from markdown_layout import code_block
from term_index import TermIndex, bind_index_targets
from concept_diagrams import ConceptDiagram


def load(path):
    return json.loads((BOOK / path).read_text())


def prose(value):
    return P(escape(value, quote=False).replace(" [S", "&#160;[S"))


def comparison(rows):
    # Use the longer text columns for evidence and reasoning; keep labels compact.
    sizes = [max(10, min(54, max(len(str(x)) for x in col))) for col in zip(*rows)]
    table = data_table([[escape(str(x), quote=False) for x in row] for row in rows], sizes)
    table.reader_compact = len(sizes) == 2
    return table


def section_body(section, *, reader=False):
    parts = [prose(p) for p in section["paragraphs"]]
    if "diagram" in section:
        parts.insert(section.get("diagramAfter", len(parts)), ConceptDiagram(BOOK, section["diagram"]))
    if "example" in section:
        ex = section["example"]
        example = [heading(ex["title"], 3), prose(ex["intro"])]
        if "code" in ex:
            example.append(code_block(ex["code"], ex.get("language", "")))
        elif "matrix" in ex:
            example.append(comparison(ex["matrix"]))
        else:
            example.append(numbered_steps([escape(s) for s in ex["steps"]]))
        example.append(prose(ex["takeaway"]))
        parts.append(KeepTogether(example))
    if "spread" in section:
        spread = section["spread"]
        parts.extend([PageBreak() if spread.get("newPage") else CondPageBreak(155),
                      heading(spread["title"], 3), prose(spread["intro"]),
                      ConceptDiagram(BOOK, spread["diagram"])])
        parts.extend(prose(p) for p in spread["paragraphs"])
        parts.append(prose(spread["takeaway"]))
    if "debrief" in section:
        debrief = section["debrief"]
        body = [prose(p) for p in debrief["paragraphs"]]
        if reader and debrief.get("folded", False):
            disclosure = KeepTogether(body)
            disclosure.reader_disclosure_title = debrief["title"]
            parts.append(disclosure)
        else:
            if debrief.get("newPage", False):
                parts.append(PageBreak())
            parts.extend([heading(debrief["title"], 3), *body])
    return parts


def build_story(*, reader=False):
    book = load("source/manuscript.json")
    display_date = date.fromisoformat(CONFIG["date"]).strftime("%B %d, %Y").replace(" 0", " ")
    story = [
        Spacer(1, 17 * mm), P("Software<br/>Security", COVER_TITLE),
        P(book["subtitle"], COVER_DECK.clone("CoverDeck", handbookHeading=True)),
        Spacer(1, 35 * mm), P("Michael Long", COVER_CREDIT),
        P(f"{display_date} · Version {CONFIG['version']}", COVER_CREDIT),
        PageBreak(), P(escape(book["introductionTitle"]), H1),
        *[prose(p) for p in book["foreword"]],
        PageBreak(), P("Contents", TOC_TITLE), TwoColumnTOC()
    ]
    for number, chapter in enumerate(book["chapters"], 1):
        opener = module_start(str(number), chapter["title"], chapter["deck"])
        for item in opener:
            if isinstance(item, ChapterIllustration):
                item.height = 245
        story.extend(opener)
        for index, section in enumerate(chapter["sections"], 1):
            if index > 1:
                story.append(PageBreak() if section.get("newPage") else CondPageBreak(118))
            story.append(heading(f"{number}.{index} {section['title']}"))
            story.extend(section_body(section, reader=reader))

    story.extend([SetNextRunningHead("Review worksheets"), PageBreak(), P("Review worksheets", H1)])
    for letter, tool in zip("AB", book["worksheets"]):
        if letter == "B":
            story.append(PageBreak())
        story.extend([heading(f"{letter}. {tool['title']}"), prose(tool["intro"])])
        if letter == "A":
            story.append(ConceptDiagram(BOOK, "Export"))
        else:
            story.append(comparison(tool["matrix"]))
        story.extend(P(p) for p in tool["prompts"])

    exercise = load("source/release-exercise.json")
    story.extend([SetNextRunningHead(exercise["title"]), PageBreak(), P(exercise["title"], H1),
                  P(exercise["deck"], DECK)])
    for i, section in enumerate(exercise["sections"]):
        if i:
            story.append(PageBreak())
        story.extend([heading(section["title"]), *section_body(section, reader=reader)])
        if "matrix" in section:
            story.append(comparison(section["matrix"]))
        if "prompts" in section:
            if reader:
                story.extend([heading("Pilot decision record", 3), numbered_steps(section["prompts"])])
            else:
                story.extend(worksheet("Pilot decision record", [(label, 2) for label in section["prompts"]]))

    story.extend([SetNextRunningHead("Notes and sources"), PageBreak(), P("Notes and sources", H1),
                  P("The source markers identify standards, technical guidance and incident reports. The two incident accounts link to the organizations that published them. The review exercises and release decisions are the author’s synthesis.", SMALL)])
    sources = load("evidence/sources.json")["sources"]
    for source in sources:
        label = source["publisher"] + " · " + source["title"]
        if reader:
            note = P(f'<b>[{source["id"]}]</b> <link href="{escape(source["url"])}">{escape(label)}</link>', BODY_TIGHT)
        else:
            note = pdf_source_note(source["id"], source["url"], label, BODY_TIGHT)
        story.append(note)
        story.append(Spacer(1, 1.0 * mm))
    story.extend([SetNextRunningHead("Index of terms"), PageBreak(), P("Index of terms", H1),
                  P("Page numbers link to the section that explains each term.", SMALL), TermIndex(BOOK)])
    changes = load("source/changelog.json")
    story.extend([SetNextRunningHead("Changelog"), PageBreak(), P("Changelog", H1),
                  prose(f"Changes since {changes['previousEdition']} ({changes['previousDate']}).")])
    reference_titles = {source["url"]: source["publisher"] + " · " + source["title"] for source in sources}
    for entry in changes["entries"]:
        story.extend([heading(entry["category"], 3), prose(entry["text"]), prose(entry["rationale"])])
        for url in entry["sources"]:
            story.append(P(f'<link href="{escape(url)}">{escape(reference_titles[url])}</link>', BODY_TIGHT))
    return story


def build_reader_story():
    """Keep the reader's subsection titles aligned with the PDF outline."""
    story = build_story(reader=True)
    bind_index_targets(story)
    for item in story:
        if hasattr(item, "_index_section_title"):
            item.text = escape(item._index_section_title, quote=False)
    return story

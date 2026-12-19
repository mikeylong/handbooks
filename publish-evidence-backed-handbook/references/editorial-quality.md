# Editorial quality contract

## Voice

Write like an experienced practitioner explaining how to make decisions under production constraints. The voice is calm, precise, direct, and evidence-aware. Prefer concrete operating language over hype, futurism, vendor promotion, or motivational filler.

Use short declarative sentences when stating a rule. Use longer prose only to explain tradeoffs or causality. Define important terms on first use and preserve distinctions that change implementation decisions.

## Reader progress

Each chapter should help the reader perform a job:

- understand the system boundary;
- choose between meaningfully different approaches;
- recognize failure signals;
- implement a contract or control;
- measure whether the intervention worked.

Organize sections around decisions, not around an inventory of technologies. A strong sequence is: problem, deciding facts, operating model, implementation guidance, failure modes, measurements, and sources.

## Claims and synthesis

- Attach citations to factual, quantitative, standards-based, vendor-specific, or time-sensitive claims.
- Mark author synthesis when multiple sources are combined into a new framework, sequence, matrix, or recommendation.
- Label inference as inference. Do not present governance conclusions or expected behavior as documented guarantees.
- Preserve uncertainty when evidence is incomplete or sources conflict.
- Avoid invented quotations, statistics, benchmark results, customer stories, and implementation guarantees.

## Examples and practical tools

Choose the form that explains the content. A diagram should show a process, sequence, decision, relationship, ownership arrangement or feedback loop. A table should support comparison across consistent fields, numerical results, or lookup/reference information. Breaking up a page of prose is not by itself a reason to add a table. Avoid replacing every table with boxes: review the reader's task and preserve the information and accessible equivalent.

Examples should expose a real contract, state transition, budget, checklist, matrix, or failure path. Avoid examples that merely repeat surrounding prose in a box.

Code and schemas must be internally coherent and safe enough to teach from. State what is illustrative, pseudocode, provider-specific, or incomplete. Consequential actions require authorization, validation, idempotency, and result verification outside model prose.

## Editing standard

- Remove repeated introductions, throat-clearing, generic summaries, and adjacent sections that make the same point.
- Prefer exact nouns and verbs. Replace vague terms such as "optimize," "smart," or "best" with the measured outcome or constraint.
- Keep acronyms, capitalization, labels, and units consistent.
- Use parallel construction in lists and tables.
- Make every table's comparison axis explicit.
- Keep captions and headings descriptive rather than clever.
- Preserve a stable hierarchy and numbering scheme across editions.

## Acceptance questions

Before approving a section, confirm:

1. What decision or action becomes easier for the reader?
2. Which claims require sources, and are those sources direct and current enough?
3. What distinction would cause a different implementation choice?
4. What failure mode or tradeoff is easy to miss?
5. Does the example demonstrate the rule rather than decorate it?
6. Is synthesis clearly separated from documented fact?
7. Can any paragraph be removed without loss?
8. Does each table support genuine comparison, numbers or lookup, and would a diagram better explain any process or relationship? Record a retained/replaced rationale for each visual.

## Mandatory whole-manuscript AI-ism audit

Apply this gate to every new or revised manuscript, including late copyedits. An AI-ism here means wording or a recurring pattern that substitutes a stock performance of expertise for something the reader can use. This is an editorial judgment about the prose. It cannot establish who wrote it.

Read from the beginning, including the material between sections. Pay particular attention to the following problems.

| Pattern | Editorial test | Repair |
| --- | --- | --- |
| Staged contrast or rhetorical question | Could a reader act on either alternative? Does the answer require a choice, observation or calculation? | State the actual consequence. Keep a question that guides a real test or lookup. |
| Repeated cadence or template | Read several openings, transitions and endings in a row. Look for automatic three-part lists, clipped commands, parallel reversals and a ritual exception at the end of every section. | Follow the sequence of the work. Keep genuinely parallel checklists, table entries and procedures. |
| Vague or inflated language | Can the reader identify the actor, object, condition and observable result? Does the sentence use an abstract label where a precise verb would do? | Name what changed and how to tell. Remove hype, invented labels, stock transitions and unsupported claims of importance. |
| Synthetic voice | Look for manufactured punchlines, motivational advice, needless scene-setting, interchangeable takeaways, rehearsed questions, forced metaphors and passages that announce or recap the next paragraph. | Start at the disputed decision or the relevant evidence. Cut the sentence when nothing is lost. Preserve the author's idiom. |
| Mechanical evidence narration | Does every example interrupt the story with an identical list of sources and a generic warning? | Attach each citation to its claim. Use accurate verbs for proposals, shipped changes and measurements. Keep uncertainty wherever it affects the decision. |

### Procedure and stopping rule

1. Freeze the starting source. Export UTF-8 text in reading order, one nonblank unit per line. Include front matter, headings, decks, body, asides, captions, diagram labels and alternatives, table rows, examples, exercises, notes, index and other authored reader copy. Include prose supplied by templates. Preserve a source locator for each unit. Verify coverage against the manuscript and each delivery surface. Protect exact source titles, technical literals, code, measurements, citations and required terminology. Keep private review files outside the reader.
2. Start a pass with `python3 scripts/prose-audit.py scan --input units.txt --review review.json`. Use the same review file for subsequent passes. The scan supplies prompts for judgment. It cannot assess voice, catch every pattern or grant a pass on its own.
3. Read every unit in context from the start, even after a single edit. Compare sections for repetition across the book. In the new pass, record the reviewer, contiguous coverage ranges and specific notes. Complete all semantic observations. For each generated flag enter `confirmed` or `dismissed` and a reason grounded in that passage. Record additional violations with their unit numbers and reasons in `findings`. A reason to keep a necessary technical contrast or an actual diagnostic question must be specific. Never dismiss a confirmed issue to reach zero.
4. Run `python3 scripts/prose-audit.py check --input units.txt --review review.json --output report.json`. Resolve incomplete evidence. For any confirmed issue, rewrite the editable source, verify the underlying claim, update affected references and record the source diff. Regenerate the full export and return to step 2. Keep earlier passes intact. A review of the changed lines alone cannot close the gate.
5. Repeat until a new complete read of the exact final export has zero confirmed violations, every flag resolved and a passing check. There is no fixed pass count. If findings persist, report the open gate and specific passages. For a read-only assignment, report findings without changing the manuscript. Pure artifact reproduction can reuse an existing clean audit only after the prose digest and coverage are verified unchanged.
6. After rendering, verify the exported text against the actual deliverables, including prose unique to an appearance or format. If wording changes, reopen the loop. Record the final SHA-256, pass history, dispositions, exact edits and validation result. Describe the result as zero confirmed findings under this review rubric. Avoid guarantees about authorship or every reader's perception.

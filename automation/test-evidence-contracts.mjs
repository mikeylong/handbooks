import {approvedChangelogEvidence} from "./lib/approved-changelog-evidence.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import {
  UNCHANGED_SUMMARY, sha256, productionEvidenceCorpus, deriveProductionCandidateVersion,
  validateResearchAccessWindow, normalizeChangelogText, prepareChangelogLedger,
  citationChangeEvidence, assertProductionChangeCapacity, bindBibliographyAccessScope,
  retainedEditionValidationReceipt,
} from "./lib/evidence-contracts.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const PYTHON = process.env.HANDBOOK_TEST_PYTHON
  ?? "/Users/mike/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3";
const outputParent = process.env.HANDBOOK_CONTRACT_TEST_OUTPUT ?? tmpdir();
await mkdir(outputParent, { recursive: true });
const output = await mkdtemp(join(outputParent, "evidence-contracts."));
console.log(`Evidence contract fixture output: ${output}`);
const writeJson = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);

function dateRecord(runDate) {
  return {
    change_id: "CHG-001", classification: "correction", section: "Evidence review metadata",
    before_text: "Last evidence review: **2026-09-30**", after_text: `Last evidence review: **${runDate}**`,
    reason: "Use the actual completed evidence-review date and scope, rather than treating a dated snapshot as proof every cited URL was reopened.",
    source_ids: ["FIX-01"], confidence: "high",
    consequence_accept: "Readers can distinguish the current review from historical citations.",
    consequence_reject: "A snapshot can imply unsupported fresh access claims.",
    reader_title: "Clarify the bibliography access scope",
    reader_what_changed: "Record the current evidence review and withdraw unverified current-date access assertions while retaining the citations.",
    reader_why: "A new build date does not establish that every cited page was freshly checked.",
  };
}

async function productionFixture(name, { genericBefore, omitAccessBinding = false, oldTimestamp = false } = {}) {
  const dir = join(output, name);
  await mkdir(dir);
  const now = new Date().toISOString();
  const runStart = new Date(Date.parse(now) - 1000).toISOString();
  const runDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  const baselineGuide = "# Fictional contract test, not a research run\nLast evidence review: **2026-09-30**\n\n## Test\nFrozen text.\n";
  const candidateGuide = baselineGuide.replace("2026-09-30", runDate);
  const entries = Array.from({ length: 64 }, (_, index) => ({
    label: `CIT-${String(index + 1).padStart(3, "0")}`,
    citation: `Fictional fixture citation ${index + 1}; no external research claim.`,
    url: `https://example.org/fixture-citation-${index + 1}`,
    accessed: true,
  }));
  entries.push({ label: "FIX-01", citation: "Fictional current-source fixture; no external research claim.", url: "https://example.org/fixture-research-paper", accessed: true });
  const baselineBook = { version: 1, citationGroups: [{ title: "Test fixtures", entries }], sectionSources: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [String(i + 1), { labels: i === 0 ? entries.map((entry) => entry.label) : ["FIX-01"] }])) };
  const candidateBook = structuredClone(baselineBook);
  candidateBook.citationGroups[0].entries.slice(0, 64).forEach((entry) => { entry.accessed = false; });
  const index = { version: 1, indexEntries: [{ id: "fixture", label: "Fixture", sections: [1] }] };
  const sources = [{
    source_id: "FIX-01", source_status: "existing", title: "Fictional source fixture", authority: "Contract test only",
    source_type: "original_research_paper", url: "https://example.org/fixture-research-paper", evidence_locator: "Synthetic fixture, not consulted evidence",
    publication_date: "not stated", last_updated: "not stated", accessed_at: now, access_status: "accessible",
    handbook_sections: ["1"], claim_evaluated: "Synthetic schema fixture", conclusion: "supports_change", notes: "This test does not perform live research.",
  }];
  const rawChanges = [dateRecord(runDate)];
  const bound = bindBibliographyAccessScope({ baselineBook, candidateBook, baselineGuide, candidateGuide, changes: rawChanges,
    metadataChangeId: "CHG-001", sources, runStart, runDate, now });
  let changes = omitAccessBinding ? rawChanges : bound.changes;
  if (genericBefore) changes = [{ ...changes[0], before_text: genericBefore, after_text: '"accessed": false' }];
  if (oldTimestamp) sources[0].accessed_at = "2026-09-30T12:00:00Z";
  await Promise.all([
    writeFile(join(dir, "AI_ENGINEERING_FIELD_GUIDE.md"), baselineGuide),
    writeFile(join(dir, "candidate-AI_ENGINEERING_FIELD_GUIDE.md"), candidateGuide),
    writeJson(join(dir, "baseline-book.json"), baselineBook), writeJson(join(dir, "candidate-book.json"), candidateBook),
    writeJson(join(dir, "baseline-index.json"), index), writeJson(join(dir, "candidate-index.json"), index),
    writeJson(join(dir, "sources.json"), sources), writeJson(join(dir, "changes.json"), changes),
    writeJson(join(dir, "bibliography-access-scope.json"), bound.audit),
    writeJson(join(dir, "coverage.json"), ["model_api_lifecycle", "serving_inference_runtime", "context_caching_retrieval", "structured_output_tools_agents", "evaluation_observability_cost_reliability", "safety_security_privacy", "original_research"].map((area_id) => ({ area_id, status: "checked", source_ids: ["FIX-01"], conclusion: "change_warranted", notes: "Synthetic schema fixture only." }))),
    writeJson(join(dir, "release-recommendation.json"), { version: 1, recommended_bump: "patch", reason: "Synthetic contract fixture." }),
    writeFile(join(dir, "sources.md"), "# Fictional sources\nFIX-01 - synthetic contract test; not live research.\n"),
    writeFile(join(dir, "blocked-sources.md"), "# Blocked sources\nNone; synthetic fixture only.\n"),
    writeFile(join(dir, "research-agent-summary.md"), "# Research agent summary\nSynthetic contract test, not a collection review.\n"),
    writeFile(join(dir, "change-report.md"), `# Fictional change report\nCHG-001\n${rawChanges[0].reader_title}\nVersion bump: patch.\n`),
  ]);
  let patch = "";
  for (const [baseline, candidate] of [["AI_ENGINEERING_FIELD_GUIDE.md", "candidate-AI_ENGINEERING_FIELD_GUIDE.md"], ["baseline-book.json", "candidate-book.json"], ["baseline-index.json", "candidate-index.json"]]) {
    const result = spawnSync("/usr/bin/diff", ["-u", join(dir, baseline), join(dir, candidate)], { encoding: "utf8" });
    assert.ok([0, 1].includes(result.status), result.stderr);
    patch += result.stdout;
  }
  await writeFile(join(dir, "exact-changes.patch"), patch);
  const args = [join(ROOT, "production-ai-engineering/automation/validate-weekly-artifacts.mjs"),
    "--artifact-dir", dir, "--baseline-guide", join(dir, "AI_ENGINEERING_FIELD_GUIDE.md"), "--candidate-guide", join(dir, "candidate-AI_ENGINEERING_FIELD_GUIDE.md"),
    "--baseline-book-json", join(dir, "baseline-book.json"), "--candidate-book-json", join(dir, "candidate-book.json"),
    "--baseline-index-json", join(dir, "baseline-index.json"), "--candidate-index-json", join(dir, "candidate-index.json"),
    "--patch", join(dir, "exact-changes.patch"), "--run-start", runStart, "--run-date", runDate];
  const result = spawnSync(process.execPath, args, { encoding: "utf8" });
  await writeFile(join(dir, "research-artifact-validation.log"), result.stdout + result.stderr);
  return { dir, result, baselineGuide, candidateGuide, baselineBook, candidateBook, index, changes, sources, runStart, runDate, now, audit: bound.audit };
}

test("Production corpus consists of exact recursive string values, never JSON fragments", () => {
  const corpus = productionEvidenceCorpus("Guide", { label: "CTX-01", accessed: true }, { index: "Term" });
  assert.equal(corpus, "Guide\nCTX-01\nTerm");
  assert.equal(corpus.includes('"accessed": true'), false);
  assert.equal(corpus.includes('"accessed":true'), false);
});

test("derive complete edition identity from approved version and timestamp suffix", () => {
  assert.equal(deriveProductionCandidateVersion("1.4.0", "20261012.153750"), "1.4.0-candidate.20261012.153750");
  for (const [version, suffix] of [["1.4", "20261012.153750"], ["1.4.0", "1.4.0-candidate.20261012.153750"], ["1.4.0", "20260230.150000"], ["1.4.0", "20261012.253750"]]) {
    assert.throws(() => deriveProductionCandidateVersion(version, suffix));
  }
});

test("real current-run timestamps pass; stale or fabricated future timestamps fail", () => {
  const scope = { runStart: "2026-10-12T22:37:50Z", now: "2026-10-12T23:00:00Z" };
  const sources = [{ source_id: "FIX-01", accessed_at: "2026-10-12T22:38:07Z" }];
  assert.equal(validateResearchAccessWindow(sources, scope).status, "passed");
  assert.throws(() => validateResearchAccessWindow([{ source_id: "FIX-01", accessed_at: "2026-10-12T16:00:00Z" }], scope), /outside/);
  assert.throws(() => validateResearchAccessWindow([{ source_id: "FIX-01", accessed_at: "2026-10-13T16:00:00Z" }], scope), /outside/);
  assert.throws(() => validateResearchAccessWindow([{ source_id: "FIX-01", accessed_at: "October 12, 2026 22:38:07 GMT" }], scope), /ISO timestamp/);
  assert.equal(sources[0].accessed_at, "2026-10-12T22:38:07Z");
});

test("author normalization matches both unchanged shared Python cleaners", async () => {
  const sample = "Anthropic’s ‘guide’ — “control”… A\u00a0B → C";
  const python = "import ast,json,sys\nfor path in sys.argv[1:]:\n tree=ast.parse(open(path).read())\n fn=next(x for x in tree.body if isinstance(x,ast.FunctionDef) and x.name=='clean')\n replacements=ast.literal_eval(next(x.value for x in fn.body if isinstance(x,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='replacements' for t in x.targets)))\n value=sys.stdin.read() if len(sys.argv)==2 else json.loads(sys.argv[-1]) if False else ''\n print(json.dumps(replacements))";
  for (const adapter of ["reportlab", "markdown"]) {
    const replacements = JSON.parse(execFileSync(PYTHON, ["-c", python, join(ROOT, `publish-evidence-backed-handbook/scripts/${adapter === "reportlab" ? "reportlab_layout.py" : "markdown_layout.py"}`)], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));
    let actual = sample;
    for (const [from, to] of Object.entries(replacements)) actual = actual.replaceAll(from, to);
    assert.equal(normalizeChangelogText(sample, { adapter }), actual);
  }
  const raw = { readerFacingContentChanged: true, summary: "Anthropic’s update", changes: [{ category: "Addition", section: "Agent’s trace", text: "Keep the agent’s evidence independent.", rationale: "Don’t rely on a viewer’s rendering.", sources: ["https://example.org/curly’url"] }] };
  const before = JSON.stringify(raw);
  const prepared = prepareChangelogLedger(raw);
  assert.equal(prepared.ledger.changes[0].text, "Keep the agent's evidence independent.");
  assert.equal(prepared.ledger.changes[0].sources[0], raw.changes[0].sources[0]);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(prepared.typographyReceipt.changed, true);
  await writeJson(join(output, "typography-receipt.json"), prepared.typographyReceipt);
});

test("unchanged PDF changelog contract rejects curly expected copy and accepts pre-authored normalized copy", async () => {
  const raw = { readerFacingContentChanged: true, summary: "A fixture correction", changes: [{
    category: "Correction or clarification", section: "Fixture", text: "Keep the agent’s evidence independent.",
    rationale: "Anthropic’s update does not prove native completion.", sources: ["https://example.org/fixture-source"],
  }] };
  const authored = prepareChangelogLedger(raw).ledger;
  const input = join(output, "changelog-contract-input.json");
  await writeJson(input, { raw, authored });
  const python = `import importlib.util,json,sys\nfrom pathlib import Path\nsys.path.insert(0,sys.argv[1])\nspec=importlib.util.spec_from_file_location('pdf_contract',Path(sys.argv[1])/'validate-pdf.py')\nmodule=importlib.util.module_from_spec(spec)\nspec.loader.exec_module(module)\nvalue=json.loads(Path(sys.argv[2]).read_text())\nclass Reader:\n outline=[{'/Title':'Changelog'}]\n pages=[{}, {}, {'/Annots':[{'/Subtype':'/Link','/A':{'/S':'/URI','/URI':'https://example.org/fixture-source'}}]}]\nreader=Reader()\nentry=value['authored']['changes'][0]\ntexts=['Cover','Contents\\n'+'Chapter entry\\n'*9+'Changelog','Changelog\\n'+entry['category']+'\\n'+entry['text']+' '+entry['rationale']]\nroles={1:'cover',2:'contents',3:'changelog'}\nresults={}\nfor key in ['raw','authored']:\n decision={'status':'passed','includeChangelog':True,'requiredPdfState':{'changelogPages':1},'expectedEntries':value[key]['changes'],'entryCount':1}\n report,failures=module.changelog_contract(reader,texts,roles,decision)\n results[key]={'report':report,'failures':failures}\nprint(json.dumps(results))`;
  const results = JSON.parse(execFileSync(PYTHON, ["-c", python, join(ROOT, "publish-evidence-backed-handbook/scripts"), input], {
    encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  }));
  assert.ok(results.raw.failures.some((failure) => failure.includes("missing entry 1 text")));
  assert.ok(results.raw.failures.some((failure) => failure.includes("missing entry 1 rationale")));
  assert.deepEqual(results.authored.failures, []);
  await writeJson(join(output, "unchanged-pdf-changelog-contract-results.json"), results);
});

test("quoted citation changes use unique per-entry raw-diff-mappable string anchors", () => {
  const beforeBook = { citationGroups: [{ entries: [{ label: "CTX-01", citation: 'Anthropic. "Effective context engineering for AI agents." 29 September 2025.', url: "https://example.org/context", accessed: true }] }] };
  const afterBook = structuredClone(beforeBook);
  afterBook.citationGroups[0].entries[0].citation += " Historical access date [CTX-01]: 30 September 2026.";
  const beforeCorpus = productionEvidenceCorpus("Guide", beforeBook, {});
  const afterCorpus = productionEvidenceCorpus("Guide", afterBook, {});
  const result = citationChangeEvidence({ beforeBook, afterBook, url: "https://example.org/context", beforeCorpus, afterCorpus });
  assert.notEqual(result.before_text, result.after_text);
  assert.ok(beforeCorpus.includes(result.before_text) && afterCorpus.includes(result.after_text));
  assert.ok(JSON.stringify(beforeBook.citationGroups[0].entries[0].citation).includes(result.before_text));
  assert.match(result.section, /CTX-01.*https:\/\/example.org\/context/);
  const booleanOnly = structuredClone(beforeBook);
  booleanOnly.citationGroups[0].entries[0].accessed = false;
  assert.throws(() => citationChangeEvidence({ beforeBook, afterBook: booleanOnly, url: "https://example.org/context", beforeCorpus, afterCorpus: productionEvidenceCorpus("Guide", booleanOnly, {}) }), /boolean-only/);
  assert.throws(() => assertProductionChangeCapacity(Array(33).fill({})), /at most 32/);
});

test("64 exact per-entry access corrections validate through the unchanged worker and changelog generator", async () => {
  const fixture = await productionFixture("access-scope-positive");
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  assert.equal(fixture.audit.corrections.length, 64);
  assert.equal(fixture.changes.length, 1);
  assert.equal(fixture.audit.currentAccessAssertions.length, 1);
  const { dir, baselineGuide, candidateGuide, runDate } = fixture;
  const materialize = spawnSync(process.execPath, [join(ROOT, "production-ai-engineering/automation/materialize-handbook-data.mjs"),
    "--book-json", join(dir, "candidate-book.json"), "--index-json", join(dir, "candidate-index.json"),
    "--book-output", join(dir, "materialized-book-data.mjs"), "--index-output", join(dir, "materialized-index-data.mjs")], { encoding: "utf8" });
  await writeFile(join(dir, "data-materialization.log"), materialize.stdout + materialize.stderr);
  assert.equal(materialize.status, 0, materialize.stderr);
  const hash = "a".repeat(64);
  await writeJson(join(dir, "baseline-changelog.json"), { previousVersion: "1.4.0", previousPublicationDate: "30 September 2026", previousPdfSha256: hash, currentSourceSha256: sha256(baselineGuide) });
  await writeFile(join(dir, "production-pdf-sha256.txt"), `${hash}  fixture-approved.pdf\n`);
  const result = spawnSync(process.execPath, [join(ROOT, "production-ai-engineering/automation/generate-candidate-changelog.mjs"),
    "--baseline", join(dir, "baseline-changelog.json"), "--baseline-source", join(dir, "AI_ENGINEERING_FIELD_GUIDE.md"),
    "--changes", join(dir, "changes.json"), "--sources", join(dir, "sources.json"), "--patch", join(dir, "exact-changes.patch"),
    "--source", join(dir, "candidate-AI_ENGINEERING_FIELD_GUIDE.md"), "--production-hash", join(dir, "production-pdf-sha256.txt"),
    "--entry-date", runDate, "--output", join(dir, "candidate-changelog.json")], { encoding: "utf8" });
  await writeFile(join(dir, "changelog-generation.log"), result.stdout + result.stderr);
  assert.equal(result.status, 0, result.stderr);
  const actual = JSON.parse(await readFile(join(dir, "candidate-changelog.json"), "utf8"));
  assert.equal(actual.items.length, 1);
  assert.equal(actual.currentSourceSha256, sha256(candidateGuide));
  assert.equal(actual.items[0].title, "Clarify the bibliography access scope");
});

test("unchanged worker rejects generic spaced and compact JSON fragments and unlinked flags", async () => {
  for (const [name, before] of [["spaced-json-negative", '"accessed": true'], ["compact-json-negative", '"accessed":true']]) {
    const fixture = await productionFixture(name, { genericBefore: before });
    assert.notEqual(fixture.result.status, 0);
    assert.match(fixture.result.stderr, /before_text is not exact baseline text/);
  }
  const unlinked = await productionFixture("unlinked-flags-negative", { omitAccessBinding: true });
  assert.notEqual(unlinked.result.status, 0);
  assert.match(unlinked.result.stderr, /Modified citation metadata is not linked to a change/);
  const stale = await productionFixture("stale-time-negative", { oldTimestamp: true });
  assert.notEqual(stale.result.status, 0);
  assert.match(stale.result.stderr, /outside the current research run window/);
});

test("access-scope audit rejects fabricated current access and unrelated citation edits", async () => {
  const fixture = await productionFixture("access-guard-base");
  const args = { ...fixture, baselineBook: fixture.baselineBook, candidateBook: structuredClone(fixture.candidateBook),
    baselineGuide: fixture.baselineGuide, candidateGuide: fixture.candidateGuide, changes: [dateRecord(fixture.runDate)], metadataChangeId: "CHG-001" };
  args.candidateBook.citationGroups[0].entries[0].accessed = true;
  assert.throws(() => bindBibliographyAccessScope(args), /without an accessible current-run source/);
  args.candidateBook.citationGroups[0].entries[0].accessed = false;
  args.candidateBook.citationGroups[0].entries[0].citation += " Unrelated wording.";
  assert.throws(() => bindBibliographyAccessScope(args), /cannot absorb unrelated/);
});

const retainedBooks = JSON.parse(await readFile(join(ROOT, "catalog.json"), "utf8")).books
  .filter(entry => entry.status === "published" && entry.id !== "production-ai-engineering");
assert(retainedBooks.some(entry => entry.id === "ai-consulting"));
for (const entry of retainedBooks) test("actual retained edition preserves approved changelog state for " + entry.id, async () => {
  const book = join(ROOT, entry.directory);
  const approvedManifest = JSON.parse(await readFile(join(book, "release-manifest.json"), "utf8"));
  const evidence = approvedChangelogEvidence(book, approvedManifest);
  const historicalDecision = evidence.decision.data;
  const approvedValidation = evidence.validation.data;
  const approvedPdfSha256 = sha256(await readFile(join(book, approvedManifest.pdf)));
  const manuscriptSha = sha256(await readFile(join(book, entry.source)));
  const args = { approvedManifest, candidateIdentity: { version: approvedManifest.version, date: approvedManifest.date },
    candidatePdfSha256: approvedPdfSha256, approvedPdfSha256,
    sourceFiles: [{ path: entry.source, approvedSha256: manuscriptSha, candidateSha256: manuscriptSha }],
    weeklyDecision: { status: "passed", readerFacingContentChanged: false, includeChangelog: false, summary: UNCHANGED_SUMMARY, entryCount: 0, expectedEntries: [], requiredPdfState: { changelogPages: 0 } },
    historicalDecision, approvedValidation };
  const result = retainedEditionValidationReceipt(args);
  assert.equal(result.receipt.newlyAuthoredChangelog, false);
  assert.equal(result.validatorDecision.includeChangelog, historicalDecision.includeChangelog);
  assert.equal(args.weeklyDecision.includeChangelog, false);
  await writeJson(join(output, "retained-" + entry.id + "-receipt.json"), result.receipt);
  for (const mutation of [
    (copy) => { copy.candidatePdfSha256 = "b".repeat(64); },
    (copy) => { copy.candidateIdentity.version = approvedManifest.version + "-different"; },
    (copy) => { copy.sourceFiles[0].candidateSha256 = "c".repeat(64); },
    (copy) => { copy.weeklyDecision.expectedEntries.push({ text: "Fake weekly change" }); },
    (copy) => { copy.historicalDecision.entryCount += 1; },
    (copy) => { copy.approvedValidation.artifactSha256 = "d".repeat(64); },
  ]) {
    const copy = structuredClone(args);
    mutation(copy);
    assert.throws(() => retainedEditionValidationReceipt(copy));
  }
});

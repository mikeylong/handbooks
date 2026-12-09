import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PRODUCTION_RESEARCH_ARTIFACTS = Object.freeze([
  "sources.md", "sources.json", "blocked-sources.md", "change-report.md",
  "changes.json", "coverage.json", "release-recommendation.json", "research-agent-summary.md",
]);

/** Consume only the successful preparation helper's actual printed handoff. */
export function parseProductionPreparationPaths(stdout) {
  const values = {};
  for (const line of stdout.split(/\r?\n/).filter(line => line.startsWith("weekly_handbook_"))) {
    const split = line.indexOf("="), key = line.slice(0, split), value = line.slice(split + 1);
    assert(split > 0 && !(key in values), `Duplicate or malformed helper output: ${key}`);
    values[key] = value;
  }
  assert(values.weekly_handbook_status === "0", "Production preparation must have printed successful status");
  const runDirectory = values.weekly_handbook_run_dir;
  assert(path.isAbsolute(runDirectory ?? ""), "Missing exact printed Production run directory");
  assert(values.weekly_handbook_candidate_edits === path.join(runDirectory, "candidate-edits"), "Candidate edits do not match the printed helper run");
  assert(values.weekly_handbook_research_output === path.join(runDirectory, "research-output"), "Research output does not match the printed helper run");
  return { runDirectory, candidateEditsDirectory: values.weekly_handbook_candidate_edits, researchOutputDirectory: values.weekly_handbook_research_output };
}

/** Read-only precheck of the importer's exact inputs and unused destinations.
 * This does not consume finalization; the helper also creates outputs exclusively.
 */
export function validateProductionResearchHandoff({ runDirectory, researchOutputDirectory }) {
  assert(path.isAbsolute(runDirectory ?? "") && path.isAbsolute(researchOutputDirectory ?? ""), "Handoff paths must be explicit absolute helper paths");
  assert(researchOutputDirectory === path.join(runDirectory, "research-output"), "Use the exact printed research-output directory, not run-root reports");
  function regularUnredirected(file, directory = false) {
    const absolute = path.resolve(file);
    for (let cursor = absolute; ; cursor = path.dirname(cursor)) {
      const info = fs.lstatSync(cursor);
      assert(!info.isSymbolicLink(), `Unsafe redirected research handoff: ${cursor}`);
      if (cursor === path.dirname(cursor)) break;
    }
    const info = fs.statSync(absolute);
    assert(directory ? info.isDirectory() : info.isFile() && info.size > 0, `Missing, empty or unsafe research artifact: ${absolute}`);
    return info;
  }
  regularUnredirected(runDirectory, true);
  regularUnredirected(researchOutputDirectory, true);
  const artifacts = PRODUCTION_RESEARCH_ARTIFACTS.map(name => {
    const file = path.join(researchOutputDirectory, name), info = regularUnredirected(file);
    const content = fs.readFileSync(file);
    if (name.endsWith(".json")) JSON.parse(content.toString("utf8"));
    return { name, path: file, bytes: info.size, sha256: sha256(content) };
  });
  for (const name of PRODUCTION_RESEARCH_ARTIFACTS) {
    const destination = path.join(runDirectory, name);
    let entry;
    try { entry = fs.lstatSync(destination); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    assert(!entry, `Research import destination already exists; preserve it: ${destination}`);
  }
  return { schemaVersion: 1, status: "passed", kind: "production-research-import-handoff", runDirectory, researchOutputDirectory, artifacts, checkedAt: new Date().toISOString(), finalizationConsumed: false };
}

export const UNCHANGED_SUMMARY = "The handbook's reader-facing content is unchanged.";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

// This deliberately mirrors collectStrings in the unchanged Production worker.
// JSON punctuation and boolean values are not members of that worker's corpus.
export function collectProductionStrings(value, output = []) {
  if (typeof value === "string") output.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectProductionStrings(item, output));
  else if (value !== null && typeof value === "object") {
    Object.values(value).forEach((item) => collectProductionStrings(item, output));
  }
  return output;
}

export function productionEvidenceCorpus(guide, book, index) {
  assert(typeof guide === "string", "Production guide must be text");
  return [guide, ...collectProductionStrings(book), ...collectProductionStrings(index)].join("\n");
}

export function deriveProductionCandidateVersion(approvedVersion, runVersion) {
  assert(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(approvedVersion), "Approved version must be a complete stable semantic version");
  assert(/^\d{8}\.\d{6}$/.test(runVersion), "run-version.txt must contain only YYYYMMDD.HHMMSS");
  const [, year, month, day, hour, minute, second] = runVersion.match(/^(\d{4})(\d{2})(\d{2})\.(\d{2})(\d{2})(\d{2})$/);
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
  assert(!Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 19) === iso.slice(0, 19), "Candidate timestamp is not a real calendar timestamp");
  return `${approvedVersion}-candidate.${runVersion}`;
}

export function validateResearchAccessWindow(sources, { runStart, now = new Date().toISOString() }) {
  assert(Array.isArray(sources) && sources.length > 0, "Research sources must be a non-empty array");
  const start = Date.parse(runStart);
  const end = Date.parse(now);
  assert(Number.isFinite(start) && Number.isFinite(end) && end >= start, "Invalid research run time window");
  const earliest = start - 10 * 60 * 1000;
  const latest = end + 10 * 60 * 1000;
  for (const source of sources) {
    assert(typeof source.accessed_at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(source.accessed_at),
      `${source.source_id}: accessed_at must be an actual ISO timestamp`);
    const accessed = Date.parse(source.accessed_at);
    assert(Number.isFinite(accessed), `${source.source_id}: accessed_at must be an actual ISO timestamp`);
    assert(accessed >= earliest && accessed <= latest, `${source.source_id}: accessed_at is outside the current research run window`);
  }
  // Do not relabel access times to the scheduled cutoff or current time. Source
  // publication eligibility is a separate check from real retrieval timestamps.
  return { status: "passed", sources: sources.length, runStart, checkedAt: now };
}

const COMMON_TYPOGRAPHY = new Map([
  ["\u2010", "-"], ["\u2011", "-"], ["\u2012", "-"], ["\u2013", "-"],
  ["\u2014", "-"], ["\u2212", "-"], ["\u2018", "'"], ["\u2019", "'"],
  ["\u201c", '"'], ["\u201d", '"'], ["\u2026", "..."], ["\u00a0", " "],
]);

export function normalizeChangelogText(text, { adapter = "reportlab" } = {}) {
  assert(typeof text === "string", "Changelog authoring text must be a string");
  assert(["reportlab", "markdown"].includes(adapter), "Unknown changelog authoring adapter");
  let authored = text;
  for (const [from, to] of COMMON_TYPOGRAPHY) authored = authored.replaceAll(from, to);
  if (adapter === "markdown") authored = authored.replaceAll("\u2192", "->");
  return authored;
}

export function prepareChangelogLedger(rawLedger, options = {}) {
  assert(rawLedger !== null && typeof rawLedger === "object" && Array.isArray(rawLedger.changes), "Invalid changelog ledger");
  const ledger = structuredClone(rawLedger);
  if (typeof ledger.summary === "string") ledger.summary = normalizeChangelogText(ledger.summary, options);
  for (const change of ledger.changes) {
    for (const field of ["category", "section", "text", "rationale"]) {
      assert(typeof change[field] === "string" && change[field].trim(), `Changelog entry is missing ${field}`);
      change[field] = normalizeChangelogText(change[field], options);
    }
    assert(Array.isArray(change.sources) && change.sources.length > 0, "Changelog entry needs direct sources");
    // URLs and exact source/manuscript diffs are intentionally never normalized.
  }
  return {
    ledger,
    typographyReceipt: {
      schemaVersion: 1,
      adapter: options.adapter ?? "reportlab",
      rawLedgerSha256: sha256(JSON.stringify(rawLedger)),
      authoredLedgerSha256: sha256(JSON.stringify(ledger)),
      changed: JSON.stringify(rawLedger) !== JSON.stringify(ledger),
      rawLedgerPreserved: true,
    },
  };
}

function occurrences(corpus, text) {
  return corpus.split(text).length - 1;
}

function citationEntry(book, url) {
  const matches = (book.citationGroups ?? []).flatMap((group) => group.entries ?? []).filter((entry) => entry.url === url);
  assert(matches.length === 1, `Citation URL must identify exactly one entry: ${url}`);
  return matches[0];
}

function stringAnchors(citation, corpus, jsonLine) {
  return [citation, ...citation.split(/["\\\u0000-\u001f]/u)]
    .map((text) => text.trim())
    .filter((text, index, all) => text.length >= 4 && all.indexOf(text) === index)
    .filter((text) => occurrences(corpus, text) === 1 && jsonLine.includes(text))
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
}

/** Return per-entry exact string anchors and full before/after citation evidence.
 * The envelope is an auxiliary report, not an extra changes.json key. A boolean-
 * only access flag change cannot honestly satisfy the existing worker contract.
 */
export function citationChangeEvidence({ beforeBook, afterBook, url, beforeCorpus, afterCorpus }) {
  const before = citationEntry(beforeBook, url);
  const after = citationEntry(afterBook, url);
  assert(before.label === after.label, `Citation label changed unexpectedly: ${url}`);
  assert(before.citation !== after.citation,
    `Citation ${before.label}: boolean-only metadata changes are not representable by the worker's exact string corpus; author an evidenced citation-string correction or stop`);
  const beforeAnchors = stringAnchors(before.citation, beforeCorpus, JSON.stringify(before.citation));
  const afterAnchors = stringAnchors(after.citation, afterCorpus, JSON.stringify(after.citation));
  const pair = beforeAnchors.flatMap((oldText) => afterAnchors.map((newText) => [oldText, newText]))
    .find(([oldText, newText]) => oldText !== newText);
  assert(pair, `Citation ${before.label}: no unique exact anchors map to raw JSON diff lines`);
  return {
    label: before.label,
    url,
    before_text: pair[0],
    after_text: pair[1],
    section: `Bibliography [${before.label}] ${url}`,
    exactCitation: { before: structuredClone(before), after: structuredClone(after) },
  };
}

export function assertProductionChangeCapacity(changes) {
  assert(Array.isArray(changes), "Production changes must be an array");
  assert(changes.length <= 32, "Production worker supports at most 32 reader-facing changes; do not start finalization with a larger ledger");
  return { status: "passed", changes: changes.length, maximum: 32 };
}

/** Bind access-flag corrections to the genuine evidence-review date change.
 * Production explicitly allows modified citation metadata to be linked by URL
 * in a change's reason. Keep every old/new entry in an auxiliary exact audit,
 * rather than pretending booleans belong to its string-only before/after corpus.
 */
export function bindBibliographyAccessScope({
  baselineBook, candidateBook, baselineGuide, candidateGuide, changes,
  metadataChangeId, sources, runStart, runDate, now,
}) {
  validateResearchAccessWindow(sources, { runStart, now });
  const result = structuredClone(changes);
  const metadata = result.find((change) => change.change_id === metadataChangeId);
  assert(metadata && metadata.classification === "correction" && /metadata/i.test(metadata.section),
    "Access-scope corrections require the genuine evidence-review metadata correction");
  assert(/^Last evidence review:\s*\*\*[^*]+\*\*$/.test(metadata.before_text)
    && metadata.after_text === `Last evidence review: **${runDate}**`
    && metadata.before_text !== metadata.after_text
    && baselineGuide.includes(metadata.before_text) && candidateGuide.includes(metadata.after_text),
  "Access-scope correction must bind exact baseline and current evidence-review date lines");
  const baselineEntries = (baselineBook.citationGroups ?? []).flatMap((group) => group.entries ?? []);
  const candidateEntries = (candidateBook.citationGroups ?? []).flatMap((group) => group.entries ?? []);
  const oldByUrl = new Map(baselineEntries.map((entry) => [entry.url, entry]));
  assert(oldByUrl.size === baselineEntries.length && new Set(candidateEntries.map((entry) => entry.url)).size === candidateEntries.length,
    "Access audit cannot accept duplicate citation URLs");
  const liveSourcesByUrl = new Map(sources.filter((source) => source.access_status === "accessible")
    .map((source) => [source.url, source]));
  const corrections = [];
  const currentAccessAssertions = [];
  for (const entry of candidateEntries) {
    const before = oldByUrl.get(entry.url);
    if (entry.accessed === true) {
      const source = liveSourcesByUrl.get(entry.url);
      assert(source, `Bibliography ${entry.label} asserts current access without an accessible current-run source: ${entry.url}`);
      const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" })
        .format(new Date(source.accessed_at));
      assert(pacificDay === runDate, `Bibliography ${entry.label} access timestamp does not match the stamped Pacific run date`);
      currentAccessAssertions.push({ label: entry.label, url: entry.url, source_id: source.source_id, accessed_at: source.accessed_at });
    }
    if (!before || before.accessed === entry.accessed) continue;
    const oldRest = structuredClone(before);
    const newRest = structuredClone(entry);
    delete oldRest.accessed;
    delete newRest.accessed;
    assert(JSON.stringify(oldRest) === JSON.stringify(newRest),
      `Bibliography ${entry.label}: access-scope audit cannot absorb unrelated citation edits`);
    assert(before.accessed === true && entry.accessed === false,
      `Bibliography ${entry.label}: this bounded correction only withdraws an unverified current-date assertion`);
    assert(!liveSourcesByUrl.has(entry.url),
      `Bibliography ${entry.label}: freshly verified source should retain its actual current access assertion`);
    corrections.push({
      label: entry.label,
      url: entry.url,
      before: structuredClone(before),
      after: structuredClone(entry),
      reason: "Withdraw the automatically generated current access date because this URL was not freshly reopened in this research run; preserve the citation itself.",
    });
  }
  assert(corrections.length > 0, "No bibliography access-scope corrections to bind");
  metadata.reason += `\nBibliography access-scope corrections linked to this actual evidence-review date update:\n${corrections.map((entry) => `[${entry.label}] ${entry.url}: accessed true -> false; citation wording and URL unchanged.`).join("\n")}`;
  assert(metadata.reason.length <= 20_000, "Per-entry bibliography access audit exceeds the worker's change-reason limit");
  assertProductionChangeCapacity(result);
  return {
    changes: result,
    audit: {
      schemaVersion: 1,
      status: "passed",
      linkedChangeId: metadataChangeId,
      runDate,
      currentAccessAssertions,
      corrections,
      exactRawJsonDiffRequired: true,
      oldAccessDatesRewritten: false,
      limitations: "Removing an unsupported current-date assertion does not establish a historical access date. No historical date is invented.",
    },
  };
}

/** Reuse approved bytes, not a newly authored unchanged edition. The unchanged
 * weekly decision remains separate; the existing historical changelog is checked
 * with its own approved decision by the unchanged PDF validator.
 */
export function retainedEditionValidationReceipt({
  approvedManifest, candidateIdentity, candidatePdfSha256, approvedPdfSha256,
  sourceFiles, weeklyDecision, historicalDecision, approvedValidation,
}) {
  const hashPattern = /^[a-f0-9]{64}$/;
  const approvedHash = approvedManifest.sha256;
  assert(hashPattern.test(approvedHash ?? ""), "Approved edition must bind a PDF SHA-256");
  assert(approvedHash === approvedPdfSha256 && approvedHash === candidatePdfSha256,
    "Retained edition requires byte-identical approved and candidate PDFs");
  assert(candidateIdentity.version === approvedManifest.version && candidateIdentity.date === approvedManifest.date,
    "Retained edition cannot acquire a new version or date");
  assert(Array.isArray(sourceFiles) && sourceFiles.length > 0, "Retained edition needs exact source comparison evidence");
  for (const file of sourceFiles) {
    assert(typeof file.path === "string" && file.path.length > 0 && hashPattern.test(file.approvedSha256 ?? "")
      && file.approvedSha256 === file.candidateSha256, `Retained source changed or unbound: ${file.path}`);
  }
  assert(weeklyDecision.status === "passed" && weeklyDecision.readerFacingContentChanged === false
    && weeklyDecision.includeChangelog === false && weeklyDecision.summary === UNCHANGED_SUMMARY
    && weeklyDecision.entryCount === 0 && Array.isArray(weeklyDecision.expectedEntries)
    && weeklyDecision.expectedEntries.length === 0 && weeklyDecision.requiredPdfState?.changelogPages === 0,
  "Retained edition weekly decision must contain no newly authored changelog");
  const hasHistoricalChangelog=historicalDecision.includeChangelog===true;
  assert(historicalDecision.status === "passed" && historicalDecision.failures?.length === 0,
    "Retained edition requires a passed distinct approved changelog decision");
  if(hasHistoricalChangelog){
    assert(historicalDecision.readerFacingContentChanged === true && historicalDecision.requiredPdfState?.changelogPages === 1
      && historicalDecision.entryCount > 0 && historicalDecision.expectedEntries?.length === historicalDecision.entryCount,
      "Retained edition requires its distinct approved historical changelog decision");
  }else{
    assert(historicalDecision.includeChangelog === false && historicalDecision.readerFacingContentChanged === false
      && historicalDecision.summary === UNCHANGED_SUMMARY && historicalDecision.requiredPdfState?.changelogPages === 0
      && historicalDecision.entryCount === 0 && historicalDecision.expectedEntries?.length === 0,
      "Retained edition without a historical changelog requires its exact approved absence decision");
  }
  const historicalCheck = approvedValidation.changelogDecision;
  assert(approvedValidation.status === "passed" && approvedValidation.failures?.length === 0
    && approvedValidation.artifactSha256 === approvedHash && historicalCheck?.decisionStatus === "passed"
    && historicalCheck.includeChangelog === hasHistoricalChangelog
    && historicalCheck.expectedEntryCount === historicalDecision.entryCount
    && historicalCheck.changelogPages?.length === (hasHistoricalChangelog?1:0)
    && (hasHistoricalChangelog ? historicalCheck.changelogPages[0] === approvedManifest.pages
      : historicalCheck.navigationEntries?.length === 0 && historicalCheck.outlineEntries?.length === 0),
    "Historical changelog validation does not bind the approved final PDF");
  return {
    receipt: {
      schemaVersion: 1,
      mode: "retained-approved-edition",
      status: "passed",
      weeklyReaderFacingContentChanged: false,
      newlyAuthoredChangelog: false,
      historicalChangelogPreserved: hasHistoricalChangelog,
      approvedChangelogStatePreserved: true,
      approvedPdfSha256: approvedHash,
      version: approvedManifest.version,
      date: approvedManifest.date,
      sourceFiles: structuredClone(sourceFiles),
      weeklyDecisionSha256: sha256(JSON.stringify(weeklyDecision)),
      historicalDecisionSha256: sha256(JSON.stringify(historicalDecision)),
      requiresActualPdfValidationWithHistoricalDecision: true,
    },
    validatorDecision: structuredClone(historicalDecision),
  };
}

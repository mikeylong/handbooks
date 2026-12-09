import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {verifyWeeklyReview} from './verify-weekly-review.mjs';

const digest = text => createHash('sha256').update(text).digest('hex');
const views = [
  'poppler-light', 'poppler-dark', 'pdfkit-light', 'pdfkit-dark',
  '390-light', '390-dark', '1440-light', '1440-dark',
];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'weekly-handbook-review-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const reviews = join(root, 'reviews');
  const id = 'fixture-guide';
  const folder = join(reviews, id);
  mkdirSync(folder, {recursive: true});
  function file(name) {
    const path = join(root, name);
    const bytes = 'Synthetic review content for ' + name;
    writeFileSync(path, bytes);
    return {path, sha256: digest(bytes)};
  }
  const files = {
    daytime: file('daytime.pdf'), lateNight: file('late-night.pdf'),
    reader: file('reader.html'), markdown: file('guide.md'), edition: file('edition.html'),
  };
  const changed = {
    id, previous: '1.0.0', version: '1.0.1', status: 'ready_for_review',
    changes: ['U07'], authorId: randomUUID(), files,
  };
  const unchanged = {
    id: 'retained-guide', previous: '2.0.0', version: '2.0.0', status: 'unchanged',
    changes: [], files: {daytime: file('retained.pdf')},
  };
  const cycle = {cycle_id: randomUUID(), ledger_sha256: digest('frozen ledger')};
  const collection = {...cycle, books: [changed, unchanged]};
  const baselineSha256 = digest('approved guide');
  const scope = {books: [
    {entry: {id, version: changed.previous, pdfSha256: baselineSha256}},
    {entry: {id: unchanged.id, version: unchanged.previous, pdfSha256: unchanged.files.daytime.sha256}},
  ]};
  const artifacts = Object.fromEntries(Object.entries(files).map(([key, ref]) => [key, ref.sha256]));
  const identity = {...cycle, id, previous: changed.previous, version: changed.version, baselineSha256, artifacts};
  const prose = {
    ...structuredClone(identity), status: 'passed', findings: [], reviewerId: randomUUID(),
    summary: 'The revised checklist names the decision maker and explains the tradeoff.',
  };
  const visual = {
    ...structuredClone(identity), status: 'passed', findings: [],
    summary: 'The new checklist fits and every illustration remains clear.',
    comparisons: Object.fromEntries(views.map(view => [view, {
      before: file(view + '-before.png'), after: file(view + '-after.png'),
      assessment: 'The heading wraps cleanly and the checklist stays within the margins.',
    }])),
  };
  const reports = {'prose-critique.json': prose, 'visual-regression.json': visual};
  function verify(options = {}) {
    for (const [name, report] of Object.entries(reports)) {
      writeFileSync(join(folder, name), JSON.stringify(report));
    }
    return verifyWeeklyReview({collection, scope, reviews, ...options});
  }
  return {root, collection, changed, unchanged, prose, visual, reports, verify};
}

test('changed editions require review while an exact retained edition needs no new reports', t => {
  const {verify, prose, visual} = fixture(t);
  assert.equal(verify().status, 'passed');
  prose.findings.push({
    location: 'Chapter 2', issue: 'Ambiguous pronoun', severity: 'blocking',
    disposition: 'fixed', reason: 'The revision names the coordinator.',
  });
  visual.findings.push({
    location: 'Page 7', issue: 'Extra space', severity: 'minor',
    disposition: 'accepted', reason: 'The break keeps the checklist together.',
  });
  assert.equal(verify().status, 'passed');
});

for (const [name, mutate] of [
  ['omitted public book', f => f.collection.books.pop()],
  ['duplicate book', f => f.collection.books.push(f.changed)],
  ['new version without changes', f => { f.changed.changes = []; }],
  ['same evidence across widths', f => {
    f.visual.comparisons['390-light'] = f.visual.comparisons['1440-light'];
  }],
  ['changed edition presented as unchanged', f => { f.changed.status = 'unchanged'; f.changed.changes = []; }],
  ['different retained PDF', f => { f.unchanged.files.daytime = f.changed.files.daytime; }],
  ['missing prose critique', f => { delete f.reports['prose-critique.json']; }],
  ['missing visual review', f => { delete f.reports['visual-regression.json']; }],
  ['missing author', f => { delete f.changed.authorId; }],
  ['missing reviewer', f => { delete f.prose.reviewerId; }],
  ['author as reviewer', f => { f.prose.reviewerId = f.changed.authorId; }],
  ['padded author identity', f => { f.prose.reviewerId = ' ' + f.changed.authorId + ' '; }],
  ['different cycle', f => { f.prose.cycle_id = randomUUID(); }],
  ['different evidence ledger', f => { f.visual.ledger_sha256 = digest('other ledger'); }],
  ['different baseline', f => { f.visual.baselineSha256 = digest('other PDF'); }],
  ['stale version', f => { f.prose.version = f.changed.previous; }],
  ['failed visual review', f => { f.visual.status = 'failed'; }],
  ['empty prose summary', f => { f.prose.summary = ' '; }],
  ['missing findings list', f => { delete f.visual.findings; }],
  ['accepted blocking issue', f => f.prose.findings.push({
    location: 'Checklist', issue: 'Missing owner', severity: 'blocking', disposition: 'accepted', reason: 'Later.',
  })],
  ['unresolved visual issue', f => f.visual.findings.push({
    location: 'Cover', issue: 'Clipped title', severity: 'minor', disposition: 'open', reason: 'Pending.',
  })],
  ['stale Markdown', f => writeFileSync(f.changed.files.markdown.path, 'edited after review')],
  ['unreviewed reader', f => { f.prose.artifacts.reader = digest('older HTML'); }],
  ['unreviewed edition page', f => { delete f.visual.artifacts.edition; }],
  ['unreviewed Late night PDF', f => { f.visual.artifacts.lateNight = digest('older dark PDF'); }],
  ['missing PDF renderer', f => { delete f.visual.comparisons['pdfkit-light']; }],
  ['missing mobile dark view', f => { delete f.visual.comparisons['390-dark']; }],
  ['missing assessment', f => { delete f.visual.comparisons['1440-light'].assessment; }],
  ['same screenshot for both sides', f => {
    const pair = f.visual.comparisons['390-light'];
    pair.after = pair.before;
  }],
  ['altered screenshot', f => writeFileSync(f.visual.comparisons['poppler-dark'].after.path, 'changed')],
]) {
  test('rejects ' + name, t => {
    const review = fixture(t);
    mutate(review);
    assert.throws(review.verify);
  });
}

function releaseFixture(t) {
  const review = fixture(t);
  const {root, collection, changed, unchanged, reports} = review;
  collection.status = 'complete';
  collection.checkpointEligible = true;
  const {id, version, files} = changed;
  const site = join(root, 'site');
  const edition = join(site, id, 'editions', 'v' + version);
  const releaseReviews = join(root, 'release-reviews');
  mkdirSync(edition, {recursive: true});
  mkdirSync(join(releaseReviews, id), {recursive: true});
  const reader = join(site, id, 'index.html');
  const markdown = join(edition, id + '-v' + version + '.md');
  const page = join(edition, 'index.html');
  writeFileSync(reader, 'Public reader');
  writeFileSync(markdown, 'Public Markdown');
  writeFileSync(page, 'Public edition page');
  const staged = {
    id, version, reader: {path: reader, sha256: digest('Public reader')},
    pdfs: [{theme: 'light', sha256: files.daytime.sha256}, {theme: 'dark', sha256: files.lateNight.sha256}],
  };
  const release = {
    commit: 'a'.repeat(40),
    books: [staged, {
      id: unchanged.id, version: unchanged.version,
      pdfs: [{theme: 'light', sha256: unchanged.files.daytime.sha256}],
    }],
  };
  const assembled = structuredClone(reports);
  for (const report of Object.values(assembled)) {
    report.commit = release.commit;
    report.artifacts.reader = staged.reader.sha256;
    report.artifacts.markdown = digest('Public Markdown');
    report.artifacts.edition = digest('Public edition page');
  }
  function verify() {
    for (const [name, report] of Object.entries(assembled)) {
      writeFileSync(join(releaseReviews, id, name), JSON.stringify(report));
    }
    return review.verify({site, release, releaseReviews});
  }
  return {collection, staged, release, assembled, markdown, page, verify};
}

test('release reviews bind the committed PDFs and separately assembled public reader and downloads', t => {
  const {verify} = releaseFixture(t);
  assert.equal(verify().status, 'passed');
});

for (const [name, mutate] of [
  ['incomplete collection', f => { f.collection.status = 'partial'; }],
  ['ineligible checkpoint', f => { f.collection.checkpointEligible = false; }],
  ['omitted public edition', f => f.release.books.pop()],
  ['unreviewed version', f => { f.staged.version = '1.0.2'; }],
  ['different release commit', f => { f.release.commit = 'b'.repeat(40); }],
  ['replaced PDF', f => { f.staged.pdfs[1].sha256 = digest('other PDF'); }],
  ['different assembled reader', f => { f.staged.reader.sha256 = digest('other reader'); }],
  ['modified Markdown', f => writeFileSync(f.markdown, 'edited')],
  ['modified edition page', f => writeFileSync(f.page, 'edited')],
  ['missing final critique', f => { delete f.assembled['prose-critique.json']; }],
  ['missing final visual comparison', f => { delete f.assembled['visual-regression.json']; }],
]) {
  test('blocks release for ' + name, t => {
    const review = releaseFixture(t);
    mutate(review);
    assert.throws(review.verify);
  });
}

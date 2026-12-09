import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadReviewScope } from './lib/public-review-scope.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const artifacts = ['daytime', 'lateNight', 'reader', 'markdown', 'edition'];
const present = value => typeof value === 'string' && value.trim().length > 0;

function verifyFile(file) {
  assert(file && isAbsolute(file.path), 'Expected an absolute evidence path');
  assert(statSync(file.path).size > 0, 'Empty evidence: ' + file.path);
  assert.equal(digest(file.path), file.sha256, 'Evidence changed: ' + file.path);
  return file.sha256;
}

function checkReviews(directory, subject, authorId) {
  for (const name of ['prose-critique', 'visual-regression']) {
    const file = join(directory, subject.id, name + '.json');
    const report = read(file);
    for (const [key, value] of Object.entries(subject)) {
      assert.deepEqual(report[key], value, file + ': mismatched ' + key);
    }
    assert.equal(report.status, 'passed', file);
    assert(present(report.summary) && Array.isArray(report.findings), file);
    for (const finding of report.findings) {
      assert([finding.location, finding.issue, finding.reason].every(present), file);
      assert(['minor', 'blocking'].includes(finding.severity), file);
      assert(finding.disposition === 'fixed' ||
        (finding.severity === 'minor' && finding.disposition === 'accepted'), 'Unresolved finding: ' + file);
    }
    if (name === 'prose-critique') {
      assert(present(authorId) && present(report.reviewerId) &&
        authorId.trim() !== report.reviewerId.trim(), 'Independent reviewer required: ' + file);
      continue;
    }
    const captures = new Set();
    for (const surface of ['poppler', 'pdfkit', '390', '1440']) {
      for (const theme of ['light', 'dark']) {
        const key = surface + '-' + theme;
        const pair = report.comparisons?.[key];
        assert(present(pair?.assessment), file + ': missing comparison ' + key);
        for (const capture of [pair.before, pair.after]) {
          verifyFile(capture);
          const { dev, ino } = statSync(capture.path, { bigint: true });
          const identity = dev + ':' + ino;
          assert(!captures.has(identity), file + ': reused capture ' + key);
          captures.add(identity);
        }
      }
    }
  }
}

export function verifyWeeklyReview({ collection, scope, reviews, release, site, releaseReviews }) {
  assert(scope?.books?.length, 'Frozen public scope required');
  const { cycle_id, ledger_sha256, books } = collection;
  assert(present(cycle_id) && /^[a-f0-9]{64}$/.test(ledger_sha256), 'Invalid cycle or ledger');
  const ids = scope.books.map(({ entry }) => entry.id).sort();
  assert.deepEqual(books.map(book => book.id).sort(), ids, 'Incomplete collection');
  if (release) {
    assert.equal(collection.status, 'complete');
    assert.equal(collection.checkpointEligible, true);
    assert.deepEqual(release.books.map(book => book.id).sort(), ids, 'Release scope drift');
  }
  const reviewed = [];
  for (const { entry } of scope.books) {
    const { id, version: previous, pdfSha256: baselineSha256 } = entry;
    const book = books.find(row => row.id === id);
    const { version, files, authorId } = book;
    assert.equal(book.previous, previous, id + ': baseline version drift');
    assert.match(version, /^\d+\.\d+\.\d+$/);
    const staged = release?.books.find(row => row.id === id);
    const pdf = theme => staged.pdfs.find(variant => variant.theme === theme).sha256;
    if (staged?.version === previous) assert.equal(pdf('light'), baselineSha256);
    if (version === previous) {
      assert.equal(book.status, 'unchanged');
      assert.deepEqual(book.changes, []);
      assert.equal(verifyFile(files.daytime), baselineSha256);
      if (staged) assert.equal(staged.version, previous);
      continue;
    }
    assert.equal(book.status, 'ready_for_review', id);
    assert(Array.isArray(book.changes) && book.changes.length, id + ': missing changes');
    const subject = { cycle_id, ledger_sha256, id, previous, version, baselineSha256,
      artifacts: Object.fromEntries(artifacts.map(key => [key, verifyFile(files[key])])) };
    checkReviews(reviews, subject, authorId);
    if (staged && staged.version === previous) continue;
    if (staged) {
      assert.equal(staged.version, version, id + ': unreviewed edition');
      assert.equal(pdf('light'), subject.artifacts.daytime);
      assert.equal(pdf('dark'), subject.artifacts.lateNight);
      const edition = join(site, id, 'editions', 'v' + version);
      checkReviews(releaseReviews, { ...subject, commit: release.commit, artifacts: {
        ...subject.artifacts, reader: staged.reader.sha256,
        markdown: digest(join(edition, id + '-v' + version + '.md')),
        edition: digest(join(edition, 'index.html')),
      } }, authorId);
    }
    reviewed.push(id);
  }
  if (release) assert(reviewed.length, 'Release contains no reviewed changes');
  return { status: 'passed', cycle_id, ledger_sha256, reviewed, release };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const keys = ['checkout', 'commit', 'site', 'release-reviews'];
  const { values } = parseArgs({ options: Object.fromEntries(
    ['collection', ...keys].map(key => [key, { type: 'string' }])) });
  const collection = read(values.collection);
  const scope = loadReviewScope(resolve(import.meta.dirname, '..'));
  assert(scope && collection.public_scope_sha256 === process.env.HANDBOOK_PUBLIC_SCOPE_SHA256,
    'Collection must use the frozen weekly scope');
  let release;
  if (keys.some(key => key in values)) {
    assert(keys.every(key => present(values[key])), 'Provide checkout, commit, site and release-reviews together');
    const { verifyReleaseBeforePr } = await import('./verify-release-before-pr.mjs');
    release = verifyReleaseBeforePr(values);
  }
  console.log(JSON.stringify(verifyWeeklyReview({ collection, scope,
    reviews: join(dirname(values.collection), 'reviews'), release,
    site: values.site, releaseReviews: values['release-reviews'] }), null, 2));
}

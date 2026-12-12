import {readFile} from 'node:fs/promises';
import {safePath, digest} from './book-sources.mjs';

const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export async function editionChangelog(source, edition, record, retainedRoutes = []) {
  if (!record || record.version !== edition.version) throw Error('Missing changelog for '+edition.id);
  const bytes = await readFile(safePath(source, record.path));
  if (digest(bytes) !== record.sha256) throw Error('Changelog source changed: '+edition.id);
  const log = JSON.parse(bytes);
  if (record.kind === 'first-edition') {
    if (log.status !== 'not-applicable') throw Error('First edition has an incompatible changelog record');
    return '<p class="edition-summary">First published edition.</p>';
  }
  if (record.kind !== 'changes' || !Array.isArray(log.items) || !log.summary) throw Error('Invalid edition changelog');
  let comparison = log.previousVersion ? `<p>Compared with ${escape(log.previousVersion)}.</p>` : '';
  if (record.previousEdition !== undefined) {
    const version = record.previousEdition;
    if (typeof version !== 'string' || version === edition.version ||
        version !== edition.baseline?.version || version !== log.previousVersion) {
      throw Error('Previous edition link differs from the approved baseline or changelog');
    }
    const route = `/${encodeURIComponent(edition.id)}/editions/v${encodeURIComponent(version)}/`;
    if (!retainedRoutes.some(entry => entry.url === route + 'index.html')) {
      throw Error('Previous edition page is missing from the retained routes: ' + route);
    }
    comparison = `<p>Compared with <a href="${escape(route)}">published edition v${escape(version)}</a>.</p>`;
  }
  return `<p class="edition-summary">${escape(log.summary)}</p>${comparison}<ol class="edition-changes">${log.items.map(item => {
    if (!item.title || !item.whatChanged || !item.why) throw Error('Incomplete changelog entry');
    return `<li><p class="edition-change-label">${escape(item.classificationLabel || item.classification)} · ${escape(item.section)}</p><h2>${escape(item.title)}</h2><p>${escape(item.whatChanged)}</p><p>${escape(item.why)}</p>${item.sources?.length ? `<p class="edition-change-sources">Sources: ${item.sources.map(s => {
      const url = new URL(s.url);
      if (!['https:','http:'].includes(url.protocol)) throw Error('Invalid changelog source URL');
      const label = s.label?.trim() || `${s.authority}: ${s.title}`;
      return `<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
    }).join(' · ')}</p>` : ''}</li>`;
  }).join('')}</ol>`;
}

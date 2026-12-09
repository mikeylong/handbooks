/** Non-publishing collection primitives. No helper is launched by this module. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {reviewScopeBooks, loadReviewScope} from './public-review-scope.mjs';

const collectionRoot=fs.realpathSync(path.resolve(import.meta.dirname,'../..'));
export const BOOK_IDS = Object.freeze(reviewScopeBooks(collectionRoot).map(row=>row.entry.id));
export const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const inside = (parent, child) => child === parent || child.startsWith(parent + path.sep);
const skip = new Set(['__pycache__', '.DS_Store', 'node_modules', '.git', '.cache']);

export function validateOutputLocation(root, output) {
  root=fs.realpathSync(root);output=path.resolve(output);
  let ancestor=output;
  while(!fs.existsSync(ancestor)){
    let stat;try{stat=fs.lstatSync(ancestor);}catch(error){if(error.code!=='ENOENT')throw error;}
    assert(!stat?.isSymbolicLink(),'Output parent must not redirect through a symlink (including a dangling link)');
    const parent=path.dirname(ancestor);assert(parent!==ancestor,'No existing output ancestor');ancestor=parent;
  }
  const actual=path.resolve(fs.realpathSync(ancestor),path.relative(ancestor,output));
  assert(actual===output, 'Output parent must not redirect through a symlink');
  const allowed=[path.join(root,'automation/validation'),path.join(root,'weekly-reviews'),'/private/tmp'];
  assert(allowed.some(parent=>inside(parent,actual)&&parent!==actual),'Output must be a new isolated validation/review or temporary directory');
  // An approved authority checkout can itself live under weekly-reviews or
  // /private/tmp. Its location never makes it a writable review destination.
  const protectedRoots=[path.join(root,'site'),path.join(root,'publish-evidence-backed-handbook'),...reviewScopeBooks(root).map(row=>{
    const authority=fs.realpathSync(row.authorityRoot??path.dirname(row.catalogPath));
    return authority===root?fs.realpathSync(row.bookRoot):authority;
  })];
  assert(protectedRoots.every(authority=>!inside(authority,actual)),'Output must be isolated from every approved authority checkout');
  assert(!fs.existsSync(output),'Output must be a fresh directory');
  return output;
}

export function ownedPath(root, relative) {
  assert(typeof relative === 'string' && !path.isAbsolute(relative), 'Expected relative input path');
  const target = path.resolve(root, relative);
  assert(inside(path.resolve(root), target), `Input escapes root: ${relative}`);
  return target;
}

export function resolveApprovedEditions(root) {
  root = fs.realpathSync(root);
  return reviewScopeBooks(root).map(row => {
    const {entry}=row, id=entry.id;
    const catalog=json(row.catalogPath);
    assert(entry.status === 'published', `${id}: not an approved published book`);
    assert(catalog.approvedPublicEditions[id] === entry.version, `${id}: catalog edition mismatch`);
    const authorityRoot=fs.realpathSync(row.authorityRoot??path.dirname(row.catalogPath));
    const bookRoot = fs.realpathSync(ownedPath(authorityRoot, entry.directory));
    assert(bookRoot===row.bookRoot && inside(authorityRoot, bookRoot), `${id}: book root escapes approved authority`);
    const manifestPath = path.join(bookRoot, 'release-manifest.json');
    const manifest = json(manifestPath);
    for (const [field, expected] of Object.entries({version: entry.version, pages: entry.pages, pdf: entry.pdf, sha256: entry.pdfSha256, title: entry.title})) {
      assert(manifest[field] === expected, `${id}: release/catalog ${field} mismatch`);
    }
    assert(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version), `${id}: invalid full edition version`);
    const pdf = fs.realpathSync(ownedPath(bookRoot, manifest.pdf));
    assert(inside(bookRoot, pdf), `${id}: released PDF escapes book`);
    assert(sha256(pdf) === manifest.sha256, `${id}: released PDF hash mismatch`);
    const configPath = path.join(bookRoot, 'pdf-config.json');
    const config = json(configPath);
    assert(config.id === id && config.version === manifest.version && config.date === manifest.date, `${id}: PDF config edition mismatch`);
    // A content-edition adapter may intentionally retain its previous-edition
    // comparison baseline. The current approved artifact is always the manifest,
    // never that older config path. Verify both without overwriting either.
    const configuredBaseline = fs.realpathSync(ownedPath(bookRoot, config.releasedPdf));
    assert(inside(bookRoot, configuredBaseline) && sha256(configuredBaseline) === config.releasedSha256, `${id}: configured comparison baseline mismatch`);
    assert(config.pages === undefined || config.pages === manifest.pages, `${id}: PDF config page identity mismatch`);
    assert(Array.isArray(config.pageSizePoints) && config.pageSizePoints.length === 2 && config.pageSizePoints.every(x => Number.isFinite(x) && x > 0), `${id}: missing governing page geometry`);
    return {id, title: entry.title, bookRoot, manifestPath, configPath, pdf, source: entry.source, adapterSource: config.source, version: manifest.version, date: manifest.date, pages: manifest.pages, sha256: manifest.sha256, renderer: config.renderer, story: config.story, pageSizePoints: config.pageSizePoints, chapterCount:config.chapterCount, configuredComparisonBaseline: configuredBaseline, catalogEntry:entry, catalogPath:row.catalogPath};
  });
}

/** Copy only build inputs. Resolve links into regular copies; never leave writable links. */
function copyInput(source, target, allowedRoots, records, relative) {
  const stat = fs.lstatSync(source);
  const resolved = fs.realpathSync(source);
  assert(allowedRoots.some(root => inside(root, resolved)), `Symlink/input escapes approved roots: ${source}`);
  if (stat.isDirectory() || fs.statSync(resolved).isDirectory()) {
    // Refuse directory links: cycles and accidental historical-tree copies are not inputs.
    assert(!stat.isSymbolicLink(), `Directory symlink is not a staging input: ${source}`);
    fs.mkdirSync(target, {recursive: true});
    for (const name of fs.readdirSync(source).sort()) {
      if (skip.has(name) || name.endsWith('.pyc') || relative.startsWith('reader') && (name==='editions' || name.endsWith('.pdf'))) continue;
      copyInput(path.join(source, name), path.join(target, name), allowedRoots, records, path.join(relative, name));
    }
  } else {
    assert(fs.statSync(resolved).isFile(), `Not a regular input: ${source}`);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(resolved, target, fs.constants.COPYFILE_EXCL);
    const hash=sha256(target);
    records.push({path: relative, sourceSha256: hash, stagedSha256: hash, dereferenced: stat.isSymbolicLink()});
  }
}

export function stageCandidate({root, edition, output}) {
  root = fs.realpathSync(root);
  output = validateOutputLocation(root,output);
  for (const book of BOOK_IDS) assert(!inside(path.join(root, book), output), 'Staging must not write into a canonical book or historical candidate');
  assert(!inside(path.join(root, 'site'), output) && !inside(path.join(root, 'publish-evidence-backed-handbook'), output), 'Staging must not write into site or toolkit');
  assert(!inside(edition.bookRoot,output),'Staging must not write into an approved authority book');
  const allowed = [root,edition.bookRoot];
  const records = [];
  fs.mkdirSync(output, {recursive: true});
  const book = path.join(output, 'book');
  fs.mkdirSync(book);
  const common = ['pdf-config.json', 'publication.json', 'publication-package.json', 'release-manifest.json', 'pdf-variants.json', 'artwork-pairs.json', 'diagram-bindings.json', 'prompt-bindings.json', 'terminal-bindings.json', 'screenshot-figures.json', 'reader-edition.json', 'changelog-decision.json', 'edition-changelog.json', 'exercise-downloads.json', 'figma-companion.json', 'package.json'];
  const readerDirectory=json(path.join(edition.bookRoot,'publication-package.json')).readerDirectory;
  const readerInputs=json(edition.configPath).readerInputs??[];
  assert(Array.isArray(readerInputs)&&readerInputs.every(input=>typeof input==='string'),'Book readerInputs must be explicit relative inputs');
  const inputs = [...common, 'source', 'assets', edition.source, readerDirectory,...readerInputs];
  if (edition.id === 'production-ai-engineering') inputs.push('handbook', 'automation/release-policy.json', 'automation/automation.toml');
  const copied = [];
  for (const relative of [...new Set(inputs.filter(Boolean))]) {
    if (copied.some(parent => relative.startsWith(parent + '/'))) continue;
    const source = ownedPath(edition.bookRoot, relative);
    if (!fs.existsSync(source)) continue;
    copyInput(source, ownedPath(book, relative), allowed, records, relative);
    copied.push(relative);
  }
  // Retain only explicitly pinned exercise downloads, never the historical
  // reader-editions tree. A candidate's new content does not reverify these.
  const exercisePath=path.join(edition.bookRoot,'exercise-downloads.json');
  const retainedExerciseInputs=[];
  if(fs.existsSync(exercisePath)) {
    const definition=json(exercisePath);
    assert(definition.schemaVersion===1&&definition.book===edition.id&&definition.version===edition.version,'Retained exercise definition does not bind the approved edition');
    assert(Array.isArray(definition.downloads)&&definition.downloads.length>0,'Retained exercise downloads missing');
    const selected=definition.exerciseEdition??edition.version;
    assert(/^\d+\.\d+\.\d+$/.test(selected),'Invalid retained exercise edition');
    const selectedParts=selected.split('.').map(BigInt),approvedParts=edition.version.split('.').map(BigInt);
    let comparison=0;for(let index=0;index<3;index++)if(selectedParts[index]!==approvedParts[index]){comparison=selectedParts[index]<approvedParts[index]?-1:1;break;}
    assert(comparison<=0,'Retained exercise edition cannot follow the current approved edition');
    const seen=new Set();
    for(const download of definition.downloads) {
      assert(typeof download.filename==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]+$/.test(download.filename),'Unsafe retained exercise filename');
      const relative=`${readerDirectory}/editions/v${selected}/${download.filename}`;
      assert(download.path===relative&&download.url===`/${edition.id}/editions/v${selected}/${download.filename}`&&!seen.has(relative),'Retained exercise route/path mismatch');seen.add(relative);
      const source=ownedPath(edition.bookRoot,relative),stat=fs.statSync(source);
      assert(stat.isFile()&&Number.isSafeInteger(download.bytes)&&download.bytes>0&&/^[a-f0-9]{64}$/.test(download.sha256??'')&&stat.size===download.bytes&&sha256(source)===download.sha256,'Retained exercise hash/size mismatch');
      copyInput(source,ownedPath(book,relative),allowed,records,relative);
      retainedExerciseInputs.push({path:relative,sha256:download.sha256,bytes:download.bytes,exerciseEdition:selected,verificationScope:'retained bytes only; native/prototype claims not reverified'});
    }
  }
  assert(fs.statSync(path.join(book, edition.source)).isFile(), 'Staged source missing');
  // Preserve the approved relative dependency too: Production's raw authoring
  // adapter reads its PDF download metadata at this path before rendering.
  const baseline = ownedPath(book,path.relative(edition.bookRoot,edition.pdf));
  fs.mkdirSync(path.dirname(baseline),{recursive:true});
  fs.copyFileSync(edition.pdf, baseline, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(baseline, 0o444);
  assert(sha256(baseline) === edition.sha256, 'Copied baseline hash mismatch');
  const configPath = path.join(book, 'pdf-config.json');
  const config = json(configPath);
  config.releasedPdf = path.relative(book, baseline);
  config.releasedSha256 = edition.sha256;
  config.pages = edition.pages;
  config.baselineMode = 'content-edition';
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  records.find(record=>record.path==='pdf-config.json').stagedSha256=sha256(configPath);
  const receipt = {schemaVersion: 1, status: 'staged', id: edition.id, book, baseline, baselineSha256: edition.sha256, protectedOrigin: edition.bookRoot, inputs: records, retainedExerciseInputs, configPath};
  fs.writeFileSync(path.join(output, 'staging.json'), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

export function verifyStaging(receipt) {
  assert(sha256(receipt.baseline) === receipt.baselineSha256, 'Staged baseline bytes drifted');
  assert((fs.statSync(receipt.baseline).mode & 0o222) === 0, 'Staged baseline is writable');
  const walk = dir => { for (const name of fs.readdirSync(dir)) { const p = path.join(dir, name); const s = fs.lstatSync(p); assert(!s.isSymbolicLink(), `Staging contains writable link: ${p}`); if (s.isDirectory()) walk(p); } };
  walk(receipt.book);
  for(const input of receipt.inputs)assert(sha256(ownedPath(receipt.book,input.path))===input.stagedSha256, `Staged input drift: ${input.path}`);
  const cfg = json(receipt.configPath);
  assert(!path.isAbsolute(cfg.releasedPdf) && fs.realpathSync(ownedPath(receipt.book, cfg.releasedPdf)) === fs.realpathSync(receipt.baseline), 'Staged config does not bind local baseline');
  return true;
}

export function preflightCollection({root, python}) {
  root = fs.realpathSync(root);
  assert(path.isAbsolute(python) && fs.existsSync(python), 'Explicit verified Python executable required');
  const editions = resolveApprovedEditions(root);
  const production=editions.find(book=>book.id==='production-ai-engineering');
  for(const name of ['prepare-weekly-handbook-review.sh','run-weekly-handbook-review.sh']){
    const script=fs.readFileSync(path.join(root,'production-ai-engineering/automation',name),'utf8');
    assert(script.includes('PRODUCTION_PDF=$("$NODE_BIN" "$AUTOMATION_DIR/resolve-production-baseline.mjs" "$WORKSPACE") || exit 64'),`Production ${name} must resolve its approved manifest baseline`);
    const resolved=spawnSync(process.execPath,[path.join(root,'production-ai-engineering/automation/resolve-production-baseline.mjs'),production.bookRoot],{encoding:'utf8',env:process.env});
    assert(resolved.status===0&&resolved.stdout.trim()===production.pdf,`Production ${name} does not target the current approved manifest PDF: ${resolved.stderr}`);
  }
  const required = ['site/site/gallery.css', 'site/site/gallery-focus.js', 'production-ai-engineering/handbook/assets/fonts', 'publish-evidence-backed-handbook/scripts/build-pdf-variants.mjs', 'publish-evidence-backed-handbook/scripts/measure-page-map.py', 'publish-evidence-backed-handbook/scripts/build-candidate-reader.mjs'];
  for (const relative of required) assert(fs.existsSync(path.join(root, relative)), `Missing preflight input: ${relative}`);
  const probe = spawnSync(python, ['-c', 'import importlib.metadata,json; print(json.dumps({p:importlib.metadata.version(p) for p in ["pypdf","reportlab","Pillow"]}))'], {encoding:'utf8', env:{...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
  assert(probe.status === 0, `PDF runtime import failed: ${probe.stderr}`);
  const pins = JSON.parse(probe.stdout);
  for (const [name, version] of Object.entries({pypdf:'6.10.0', reportlab:'4.4.9', Pillow:'12.3.0'})) assert(pins[name] === version, `${name} must be ${version}, found ${pins[name]}`);
  const inspection = spawnSync(python, ['-c', `import json,sys,importlib.util,os\nfrom pathlib import Path\nfrom pypdf import PdfReader\nsys.path.insert(0,str(Path(os.environ['HANDBOOK_PUBLISHING_TOOLKIT'])/'scripts'))\nrows=json.loads(sys.argv[1]); out=[]\nfor row in rows:\n r=PdfReader(row['pdf'],strict=True)\n assert len(r.pages)==row['pages'], row['id']+': page count mismatch'\n box=[float(r.pages[0].mediabox.width),float(r.pages[0].mediabox.height)]\n assert all(abs(a-b)<0.01 for a,b in zip(box,row['pageSizePoints'])),row['id']+': governing geometry mismatch'\n if row['renderer']=='reportlab':\n  os.environ['HANDBOOK_BOOK_ROOT']=row['bookRoot'];os.environ['HANDBOOK_PDF_CONFIG']=Path(row['configPath']).read_text();os.environ['HANDBOOK_PDF_THEME']='light'\n  sys.path.insert(0,str(Path(row['bookRoot'])/'source'))\n  spec=importlib.util.spec_from_file_location('probe_'+row['id'].replace('-','_'),Path(row['bookRoot'])/row['adapterSource']);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\n  assert callable(getattr(m,row['story'],None)),row['id']+': story callable missing'\n out.append({'id':row['id'],'pages':len(r.pages),'pageSizePoints':box,'story':row.get('story'),'status':'passed'})\nprint(json.dumps(out))`, JSON.stringify(editions)], {encoding:'utf8', env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',HANDBOOK_PUBLISHING_TOOLKIT:path.join(root,'publish-evidence-backed-handbook')}});
  assert(inspection.status === 0, `Book adapter preflight failed: ${inspection.stderr}`);
  return {schemaVersion:1, status:'passed', kind:'static-preflight-not-release-approval', root, python, runtime:pins, editions, books:JSON.parse(inspection.stdout), assetsDirectory:path.join(root,'site/site'), fontsDirectory:path.join(root,'production-ai-engineering/handbook/assets/fonts'), publicationApproved:false};
}

/** Persist a single attempt BEFORE invocation. Failures never unlock retries. */
export function runPhaseOnce({directory, book, phase, prerequisites=[], worker}) {
  assert(BOOK_IDS.includes(book) && /^[a-z][a-z0-9-]*$/.test(phase), 'Invalid phase identity');
  assert(prerequisites.length>0 && prerequisites.every(item => item?.status === 'passed'), `${book}/${phase}: prerequisite failed, omitted or incomplete`);
  if(phase==='finalization')for(const name of ['preflight','research-artifacts','exact-changelog','frozen-ledger'])assert(prerequisites.some(item=>item.name===name),`${book}/${phase}: prerequisite ${name} missing`);
  const bookDir = path.join(directory, book);
  const claim = path.join(bookDir, `${phase}.json`);
  validateOutputLocation(path.resolve(import.meta.dirname,'../..'),claim);
  assert(typeof worker==='function' && worker.constructor.name!=='AsyncFunction','Synchronous phase worker required');
  fs.mkdirSync(bookDir, {recursive:true});
  const fd = fs.openSync(claim, 'wx');
  const record = {schemaVersion:1, book, phase, status:'running', attempts:1, startedAt:new Date().toISOString()};
  fs.writeFileSync(fd, JSON.stringify(record, null, 2)+'\n');
  fs.closeSync(fd);
  try {
    const result = worker();
    assert(!result || typeof result.then !== 'function', 'Synchronous phase worker required');
    assert(result?.status === 'passed', `${book}/${phase}: worker did not pass`);
    Object.assign(record, {status:'passed', result});
  } catch (error) {
    Object.assign(record, {status:'failed', error:String(error.message ?? error)});
  }
  record.finishedAt = new Date().toISOString();
  fs.writeFileSync(claim, JSON.stringify(record, null, 2)+'\n');
  return record;
}

/** A fixture receipt is not evidence review or release approval. Bind it to code. */
export function toolingFingerprint(root, {manifestOnly=false}={}) {
  // Hash logical input names and exact bytes, so managed transport may relocate
  // the same frozen inputs without weakening any source/artifact identity.
  const editions=resolveApprovedEditions(root),files=new Map();
  const logical=file=>{
    const edition=editions.find(book=>inside(book.bookRoot,file));
    return edition?`books/${edition.id}/${path.relative(edition.bookRoot,file)}`:path.relative(root,file);
  };
  const add=file=>files.set(logical(file),sha256(file));
  const walk=dir=>{for(const name of fs.readdirSync(dir).sort()){
    if(skip.has(name)||name==='validation'||name==='logs'||name==='editions'||name.endsWith('.pyc'))continue;
    const p=path.join(dir,name),stat=fs.lstatSync(p);if(stat.isDirectory())walk(p);else if(stat.isFile()&&!(name.endsWith('.pdf')&&logical(p).includes('/reader/')))add(p);
  }};
  walk(path.join(root,'automation'));
  for(const relative of ['publish-evidence-backed-handbook/scripts','publish-evidence-backed-handbook/requirements.txt','publish-evidence-backed-handbook/handbook-spec.json','publish-evidence-backed-handbook/assets','publish-evidence-backed-handbook/references','site/site/gallery.css','site/site/gallery-focus.js']){
    const p=path.join(root,relative);if(fs.statSync(p).isDirectory())walk(p);else add(p);
  }
  for(const edition of editions){
    const config=json(edition.configPath);
    // Book-specific tooling follows the resolved approved edition, including
    // external authority checkouts, just as staging and managed assembly do.
    for(const relative of ['pdf-config.json','release-manifest.json','publication.json','publication-package.json','artwork-pairs.json','diagram-bindings.json','prompt-bindings.json','terminal-bindings.json','screenshot-figures.json','exercise-downloads.json','figma-companion.json','reader-edition.json','pdf-variants.json','changelog-decision.json','edition-changelog.json',edition.source,'source','assets','reader',...(config.readerInputs??[]),...(edition.id==='production-ai-engineering'?['handbook','automation']:[])]){
      const p=ownedPath(edition.bookRoot,relative);if(!fs.existsSync(p))continue;if(fs.statSync(p).isDirectory())walk(p);else add(p);
    }
    // These reviewed orchestration helpers are collection-owned tooling, not
    // edition content. Overlay them explicitly in host and transported inputs.
    if(edition.id==='production-ai-engineering')for(const name of ['prepare-weekly-handbook-review.sh','run-weekly-handbook-review.sh','resolve-production-baseline.mjs']){
      const file=path.join(root,'production-ai-engineering/automation',name);
      files.set(`books/${edition.id}/automation/${name}`,sha256(file));
    }
    const exercises=path.join(edition.bookRoot,'exercise-downloads.json');
    if(fs.existsSync(exercises))for(const row of json(exercises).downloads)add(ownedPath(edition.bookRoot,row.path));
  }
  const publicMetadata=editions.map(book=>book.catalogEntry).sort((a,b)=>a.id.localeCompare(b.id));
  if(manifestOnly)return {publicMetadata,files:Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b)))};
  return crypto.createHash('sha256').update(JSON.stringify(publicMetadata)+'\n'+[...files].sort(([a],[b])=>a.localeCompare(b)).map(([name,hash])=>`${name}\0${hash}\n`).join('')).digest('hex');
}

export function requireFixtureReceipt(root, receipt) {
  assert(receipt?.status === 'passed' && receipt.kind === 'collection-pipeline-fixtures', 'Full pipeline fixture receipt required');
  assert(receipt.toolingSha256 === toolingFingerprint(root), 'Fixture receipt is stale for current tooling');
  for (const required of ['staging','identity','evidence','pageMaps','readers','bookBuild','changedAndUnchangedPdf','protectedInputs']) assert(receipt.gates?.[required] === 'passed', `Fixture gate missing: ${required}`);
  validateFixtureProofs(receipt.proofs, {root, toolingSha256:receipt.toolingSha256});
  assert(receipt.publicationApproved === false, 'Fixture receipt cannot approve publication');
  return true;
}

export function requireWireHttpBrowserProof(browser) {
  assert(browser?.status==='passed'&&browser.transport==='tcp'&&browser.wireHttpVerified===true,
    'Real TCP HTTP browser proof required; intercepted diagnostic transport cannot authorize a review');
  return {status:'passed',transport:'tcp',wireHttpVerified:true};
}

export function validateFixtureProofs(proofs, {root, toolingSha256}={}) {
  const reports={};
  for(const key of ['productionPdf','sharedPdf','bookBuild','readers','browser','crossRenderer','protectedInputs','package','artifactInventory']){
    const proof=proofs?.[key];assert(proof&&path.isAbsolute(proof.path??'')&&/^[a-f0-9]{64}$/.test(proof.sha256??''),`${key}: explicit retained proof/hash required`);
    assert(fs.existsSync(proof.path)&&sha256(proof.path)===proof.sha256,`${key}: retained proof missing or changed`);
    const report=json(proof.path);assert(report.status==='passed',`${key}: proof not passed`);reports[key]=report;
  }
  const production=reports.productionPdf;
  const inventory=reports.artifactInventory;
  assert(inventory.kind==='retained-fixture-artifact-inventory'&&inventory.files?.length>0,'Exact fixture artifact inventory missing');
  for(const file of inventory.files)assert(path.isAbsolute(file.path)&&sha256(file.path)===file.sha256,'Retained fixture artifact changed or missing: '+file.path);
  assert(production.protectedInputsUnchanged&&production.fixtures?.length===2&&['changed','unchanged'].every(name=>production.fixtures.some(row=>row.fixture===name&&row.status==='passed')), 'Production changed/unchanged coverage missing');
  for(const row of production.fixtures)assert(sha256(row.pdf)===row.sha256,'Production fixture PDF changed');
  const cross=reports.crossRenderer;
  assert(cross.artifacts?.length>=7,'Cross-renderer fixture coverage missing');
  const artifacts=new Set();
  for(const row of cross.artifacts){
    assert(row.status==='passed'&&sha256(row.pdf)===row.sha256,'Cross-renderer artifact changed');artifacts.add(row.sha256);
    for(const name of ['poppler','pdfkit']){
      const renderer=row.renderers?.find(item=>item.renderer===name);
      assert(renderer?.exitCode===0&&renderer.pages===row.pages,'Incomplete cross-renderer page coverage');
      assert(fs.existsSync(renderer.directory)&&fs.readdirSync(renderer.directory).filter(file=>/^page-.*\.png$/.test(file)).length===row.pages,'Cross-renderer page images missing');
    }
  }
  const shared=reports.sharedPdf;
  assert(shared.fixtures?.length>=3&&shared.negativeCases?.length>=6&&shared.fixtures.some(row=>row.pages?.[0]>=26),'Shared PDF/future-title/negative coverage missing');
  for(const pair of shared.fixtures)assert(pair.status==='passed'&&artifacts.has(pair.retainedSha256)&&artifacts.has(pair.candidateSha256),'Shared pair is not covered by exact cross-renderer proof');
  const build=reports.bookBuild;
  assert(build.kind==='fresh-book-build-pipeline-fixtures'&&build.fixtureOnly&&build.publicationApproved===false,'Wrong book-build proof type');
  if(toolingSha256)assert(build.toolingUnchanged&&build.toolingSha256===toolingSha256,'Book-build proof is stale for current tooling');
  const inventoried=new Set(inventory.files.map(file=>file.path));
  const covered=directory=>{for(const name of fs.readdirSync(directory)){const file=path.join(directory,name),stat=fs.lstatSync(file);assert(!stat.isSymbolicLink(),'Fixture artifact tree contains a redirect');if(stat.isDirectory())covered(file);else assert(stat.isFile()&&inventoried.has(file),'Fixture artifact absent from retained inventory: '+file);}};
  assert(inventory.bookBuildReportSha256===proofs.bookBuild.sha256,'Artifact inventory binds a different book build');
  covered(build.output);
  for(const id of BOOK_IDS){
    const book=build.books?.find(row=>row.id===id);assert(book?.status==='passed'&&book.protectedInputs==='passed',`${id}: full build/reader fixture missing`);
    const status=json(book.readerResult);assert(status.status==='passed'&&status.edition.sha256===book.identity.sha256&&sha256(book.pdfs.daytime)===book.identity.sha256,`${id}: same-artifact reader identity changed`);
    assert(status.candidatePackage?.downloadPlacements?.groups===3,`${id}: same-artifact reader download placement proof missing`);
    assert(sha256(status.reader)===status.readerSha256&&sha256(status.markdown)===status.markdownSha256,`${id}: reader/Markdown fixture changed`);
    for(const theme of ['daytime','lateNight']){const map=json(book.pageMaps[theme]),hash=sha256(book.pdfs[theme]);assert(map.pdfSha256===hash,`${id}: fixture map no longer binds PDF`);assert(artifacts.has(hash),`${id}: exact book PDF lacks cross-renderer proof`);}
  }
  const readers=reports.readers,browser=reports.browser;
  requireWireHttpBrowserProof(browser);
  assert(browser.kind==='same-artifact-candidate-browser-fixtures'&&browser.bookBuildReportSha256===proofs.bookBuild.sha256&&browser.protectedInputs?.status==='passed'&&browser.bookBuildReportUnchanged,'Browser proof does not bind the same fresh book build');
  if(toolingSha256)assert(browser.toolingUnchanged&&browser.toolingStartSha256===toolingSha256&&browser.toolingEndSha256===toolingSha256,'Browser proof is stale for current tooling');
  for(const id of BOOK_IDS){
    assert(readers.results?.some(row=>row.name===id+' real candidate assembly'&&row.status==='passed'&&row.packageGate?.downloadPlacements?.groups===3),`${id}: reader download placement coverage missing`);
    const row=browser.books?.find(row=>row.book===id);assert(row?.status==='passed'&&row.decodedImages>0&&row.cover?.length>=6&&row.downloads?.length===2&&row.system?.status==='passed',`${id}: browser coverage missing`);
    const book=build.books.find(book=>book.id===id);assert(row.identity.sha256===book.identity.sha256,`${id}: browser artifact identity differs`);
    for(const width of [390,1440])for(const mode of ['light','dark'])assert(row.responsive?.some(item=>item.width===width&&item.mode===mode&&!item.overflow),`${id}: responsive/theme coverage missing`);
    assert(row.fallbacks?.some(item=>item.blockedStorage)&&row.fallbacks.some(item=>item.themeScriptAbsent),`${id}: browser fallback coverage missing`);
  }
  assert(readers.results.some(row=>row.name==='frozen-fixture-inputs-unchanged'&&row.status==='passed'),'Reader frozen input audit missing');
  const protectedInputs=reports.protectedInputs;
  assert(protectedInputs.kind==='orchestration-repair-protected-inputs'&&protectedInputs.checkedFiles>0&&protectedInputs.canonicalProtectedChanges?.length===0,'Wrong or incomplete protected-input proof');
  if(root){
    assert(sha256(protectedInputs.baseline)===protectedInputs.baselineSha256,'Protected baseline receipt changed');
    const baseline=json(protectedInputs.baseline),allowed=new Set(['publish-evidence-backed-handbook/references/specimen/manifest.json','publish-evidence-backed-handbook/scripts/build-candidate-reader.mjs','publish-evidence-backed-handbook/scripts/test-candidate-reader.mjs','publish-evidence-backed-handbook/scripts/measure-page-map.py','publish-evidence-backed-handbook/scripts/test-measured-page-map.py']);
    assert(Object.keys(baseline.files).length+(baseline.externalFiles??[]).length===protectedInputs.checkedFiles,'Protected baseline coverage differs');
    for(const [relative,entry]of Object.entries(baseline.files))if(!allowed.has(relative))assert(sha256(ownedPath(root,relative))===entry.sha256,'Protected input changed since fixture audit: '+relative);
    const approved=resolveApprovedEditions(root);
    for(const entry of baseline.externalFiles??[]){
      const book=approved.find(book=>book.id===entry.book);
      assert(book&&book.bookRoot!==root&&sha256(ownedPath(book.bookRoot,entry.path))===entry.sha256,'Approved external source changed since fixture audit: '+entry.book+'/'+entry.path);
    }
  }
  assert(reports.package.schemaVersion===1&&reports.package.stats?.specimenPages===12&&reports.package.failures?.length===0,'Portable package proof incomplete');
  return reports;
}

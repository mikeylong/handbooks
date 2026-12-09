#!/usr/bin/env node
/** Fresh, synthetic-only PDF -> measured maps -> strict validation -> reader proof.
 * Never launches collection helpers, research workers, or a publishing operation.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {resolveApprovedEditions, stageCandidate, verifyStaging, validateOutputLocation, preflightCollection, sha256, toolingFingerprint} from './lib/collection-runtime.mjs';
import {prepareChangelogLedger, retainedEditionValidationReceipt, UNCHANGED_SUMMARY} from './lib/evidence-contracts.mjs';
import {approvedChangelogEvidence, prepareClaudeFixtureText, prepareReportlabFixtureText} from './lib/approved-changelog-evidence.mjs';
import {buildCandidateReader, measureCandidatePdf} from '../publish-evidence-backed-handbook/scripts/build-candidate-reader.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => {fs.mkdirSync(path.dirname(file), {recursive:true});fs.writeFileSync(file, JSON.stringify(value,null,2)+'\n');return file;};
const assert = (condition, message) => {if(!condition)throw Error(message);};
const exists = file => fs.existsSync(file);

const label = date => new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
const fixtureNoteMarker='SYNTHETIC PIPELINE FIXTURE ONLY.';
const compact=text=>text.replace(/\s+/g,' ').trim();

async function execute(executable, args, {cwd, output, name, env}) {
  fs.mkdirSync(path.join(output,'logs'),{recursive:true});
  const receipt=path.join(output,'logs',name+'.json');
  const fd=fs.openSync(receipt,'wx');
  const record={name,status:'running',workerAttempts:1,startedAt:new Date().toISOString(),executable,args,cwd};
  fs.writeFileSync(fd,JSON.stringify(record,null,2)+'\n');fs.closeSync(fd);
  const logfile=path.join(output,'logs',name+'.log');const log=fs.createWriteStream(logfile,{flags:'wx'});
  const child=spawn(executable,args,{cwd,env,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
  let spawnError;
  child.on('error',error=>{spawnError=error;});
  const code=await new Promise(resolve=>child.on('close',resolve));
  await new Promise(resolve=>log.end(resolve));
  Object.assign(record,{status:code===0&&!spawnError?'passed':'failed',exitCode:code,error:spawnError?.message,finishedAt:new Date().toISOString(),log:logfile});
  save(receipt,record);
  assert(record.status==='passed',`${name} failed; preserved ${logfile}`);
  return record;
}

function evalWrapper() {
  return `# SYNTHETIC PIPELINE FIXTURE ONLY. Never an authorized handbook revision.\nimport json, runpy\nfrom pathlib import Path\nfrom xml.sax.saxutils import escape\n_original = runpy.run_path(str(Path(__file__).with_name("fixture_original_build_handbook.py")))\nglobals().update({key: value for key, value in _original.items() if not key.startswith("__")})\n_original_story = _original["build_release_story"]\n_fixture_root = Path(__file__).resolve().parents[1]\ndef build_release_story():\n    config = json.loads((_fixture_root / "pdf-config.json").read_text())\n    state = json.loads((_fixture_root / "source/fixture-state.json").read_text())\n    ledger = json.loads((_fixture_root / "source/fixture-changelog.json").read_text())\n    story = _original_story()\n    matched = 0\n    for i, flow in enumerate(story):\n        if isinstance(flow, Paragraph) and flow.getPlainText().strip().endswith("Version " + state["approvedVersion"]):\n            story[i] = P(escape(state["editionLabel"]), SMALL)\n            matched += 1\n    assert matched == 1, "Synthetic fixture must replace exactly one cover identity"\n    story.extend([PageBreak(), P(escape(state["bodyNote"]))])\n    if state["includeChangelog"]:\n        story.extend([SetNextRunningHead("Changelog"), PageBreak(), heading("Changelog", 1), P(escape(ledger["summary"]), SMALL)])\n        for change in ledger["changes"]:\n            story.extend([P("<b>" + escape(change["category"]) + ".</b> " + escape(change["text"])), P(escape(change["rationale"]))])\n            for url in change["sources"]:\n                story.append(P('<link href="' + escape(url) + '"><u>Fixture context</u></link>', SMALL))\n    return story\n`;
}

function prepareChangedFixture({edition,staged,output,date,stamp}) {
  const config=read(staged.configPath);
  config.version=`${edition.version}-fixture.${stamp}`;config.date=date;delete config.pages;
  const editionLabel=`${label(date)} | Version ${config.version}`;
  const raw={schemaVersion:1,readerFacingContentChanged:true,summary:'Synthetic pipeline fixture only; not an approved edition or a research update.',changes:[{category:'Addition',section:'Synthetic build fixture',text:'Add a clearly marked synthetic fixture note to test the author’s PDF and reader pipeline.',rationale:'This test-only note verifies normalized changelog authoring and exact edition identity; it makes no new external claim.',sources:[`https://handbooks.surfaces.systems/${edition.id}/`]}]};
  const prepared=prepareChangelogLedger(raw,{adapter:edition.id==='claude-design'?'markdown':'reportlab'});
  save(path.join(output,'raw-change-ledger.json'),raw);
  const ledger=save(path.join(output,'authored-change-ledger.json'),prepared.ledger);
  save(path.join(output,'typography-receipt.json'),prepared.typographyReceipt);
  assert(prepared.typographyReceipt.changed,'Fixture must exercise pre-authoring apostrophe normalization');
  const bodyNote='SYNTHETIC PIPELINE FIXTURE ONLY. This test-only paragraph verifies that a newly authored body change travels from staged source through both PDF appearances and the candidate reader. It is not approved handbook guidance or a research finding.';
  if(edition.id==='ai-evaluation') {
    const source=path.join(staged.book,edition.source);
    const approved=approvedChangelogEvidence(edition.bookRoot,read(edition.manifestPath));
    const original=prepareReportlabFixtureText(fs.readFileSync(source,'utf8'),{approvedDecision:approved.decision.data});
    fs.writeFileSync(path.join(path.dirname(source),'fixture_original_build_handbook.py'),original,{flag:'wx'});
    fs.writeFileSync(source,evalWrapper());
    save(path.join(staged.book,'source/fixture-changelog.json'),prepared.ledger);
    save(path.join(staged.book,'source/fixture-state.json'),{approvedVersion:edition.version,editionLabel,bodyNote,includeChangelog:false});
  } else {
    const source=path.join(staged.book,edition.source);let manuscript=fs.readFileSync(source,'utf8');
    const approved=approvedChangelogEvidence(edition.bookRoot,read(edition.manifestPath));
    manuscript=prepareClaudeFixtureText(manuscript,{approvedDecision:approved.decision.data,editionLabel,bodyNote});
    fs.writeFileSync(source,manuscript);config.editionLabel=editionLabel;
  }
  save(staged.configPath,config);
  const authorizeChangelog=()=>{
    if(edition.id==='ai-evaluation') {
      const file=path.join(staged.book,'source/fixture-state.json');const state=read(file);state.includeChangelog=true;save(file,state);
    } else {
      let markdown='\n<pagebreak>\n\n# Changelog\n\n'+prepared.ledger.summary+'\n';
      for(const change of prepared.ledger.changes) markdown+='\n**'+change.category+'.** '+change.text+' '+change.rationale+'\n\n'+change.sources.map(url=>'[Fixture context]('+url+')').join('\n')+'\n';
      fs.appendFileSync(path.join(staged.book,edition.source),markdown);
    }
  };
  return {config,ledger,authorizeChangelog};
}

async function bookPipeline({root,python,edition,output,preflight,date,stamp}) {
  fs.mkdirSync(output,{recursive:true});
  const result={schemaVersion:1,id:edition.id,status:'running',fixtureOnly:true,publicationApproved:false,startedAt:new Date().toISOString()};
  const statusFile=path.join(output,'book-build-result.json');save(statusFile,result);
  const toolkit=path.join(root,'publish-evidence-backed-handbook'),scripts=path.join(toolkit,'scripts');
  const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',HANDBOOK_PUBLISHING_TOOLKIT:toolkit};
  const run=(executable,args,name)=>execute(executable,args,{cwd:root,output,name,env});
  let phase='stage-fresh-canonical';
  try {
    const staged=stageCandidate({root,edition,output:path.join(output,'staged')});verifyStaging(staged);
    result.staging=path.join(output,'staged/staging.json');
    const adapter=read(path.join(root,'automation/book-review-adapters.json')).books[edition.id];
    assert(adapter,'Public title lacks an explicit fixture adapter: '+edition.id);
    const retained=adapter.fixture==='retained-reportlab';
    assert(retained||adapter.fixture==='changed-reportlab'||adapter.fixture==='changed-markdown','Unsupported non-Production fixture adapter');
    const chapters=edition.chapterCount??adapter.chapters;assert(Number.isSafeInteger(chapters)&&chapters>0,'Authored chapter count required');
    const map=async(pdf,identity,name)=>{const target=path.join(output,name+'-page-map.json');await run(python,[path.join(scripts,'measure-page-map.py'),'--pdf',pdf,'--identity',identity,'--chapters',String(chapters),'--output',target],'map-'+name);return target;};
    const build=async(theme,name)=>{const pdf=path.join(output,name+'.pdf');await run(process.execPath,[path.join(scripts,'build-pdf-variants.mjs'),'--book',staged.book,'--config',staged.configPath,'--theme',theme,'--output',pdf,'--python',python],'build-'+name);return pdf;};
    const compare=async(pdf,candidateMap,name)=>{const dir=path.join(output,name);await run(python,[path.join(scripts,'compare-editions.py'),'--previous-pdf',staged.baseline,'--candidate-pdf',pdf,'--previous-source',path.join(edition.bookRoot,edition.source),'--candidate-source',path.join(staged.book,edition.source),'--previous-page-map',approvedMap,'--candidate-page-map',candidateMap,'--output-dir',dir],name);return path.join(dir,'edition-diff.json');};
    phase='measure-approved-baseline';
    const approvedMap=await map(staged.baseline,edition.configPath,'approved');
    let decision,day;
    if(retained) {
      phase='retain-approved-edition';
      day=path.join(output,'daytime.pdf');fs.copyFileSync(staged.baseline,day,fs.constants.COPYFILE_EXCL);
      assert(sha256(day)===edition.sha256,'Retained approved bytes changed');
      const comparisonMap=await map(day,staged.configPath,'retained-comparison');
      const diff=await compare(day,comparisonMap,'comparison');
      const ledger=save(path.join(output,'weekly-change-ledger.json'),{readerFacingContentChanged:false,summary:UNCHANGED_SUMMARY,changes:[]});
      const weekly=path.join(output,'weekly-changelog-decision.json');
      await run(python,[path.join(scripts,'decide-changelog.py'),'--edition-diff',diff,'--change-ledger',ledger,'--output',weekly],'weekly-changelog-decision');
      const manifest=read(edition.manifestPath),approved=approvedChangelogEvidence(edition.bookRoot,manifest);
      const sourceFiles=[...new Set([edition.source,edition.adapterSource])].map(relative=>({path:relative,approvedSha256:sha256(path.join(edition.bookRoot,relative)),candidateSha256:sha256(path.join(staged.book,relative))}));
      const retained=retainedEditionValidationReceipt({approvedManifest:manifest,candidateIdentity:{version:manifest.version,date:manifest.date},candidatePdfSha256:sha256(day),approvedPdfSha256:sha256(edition.pdf),sourceFiles,weeklyDecision:read(weekly),historicalDecision:approved.decision.data,approvedValidation:approved.validation.data});
      save(path.join(output,'retained-edition-receipt.json'),retained.receipt);decision=save(path.join(output,'pdf-historical-changelog-decision.json'),retained.validatorDecision);
      const config=read(staged.configPath);config.baselineMode='appearance-companion';save(staged.configPath,config);
      result.mode='unchanged-retained-approved-bytes';result.weeklyDecision=weekly;result.retainedReceipt=path.join(output,'retained-edition-receipt.json');
    } else {
      phase='author-synthetic-fixture';
      const fixture=prepareChangedFixture({edition,staged,output,date,stamp});
      phase='build-real-comparison';
      const comparisonPdf=await build('light','comparison-daytime');
      const comparisonMap=await map(comparisonPdf,staged.configPath,'comparison');
      const diff=await compare(comparisonPdf,comparisonMap,'comparison');
      assert(read(diff).readerFacingContentChanged===true,'Synthetic body change did not reach the real PDF');
      phase='decide-normalized-changelog';decision=path.join(output,'changelog-decision.json');
      await run(python,[path.join(scripts,'decide-changelog.py'),'--edition-diff',diff,'--change-ledger',fixture.ledger,'--output',decision],'changelog-decision');
      fixture.authorizeChangelog();
      phase='build-final-daytime';day=await build('light','daytime');
      result.mode='changed-synthetic-fixture';result.rawLedger=path.join(output,'raw-change-ledger.json');result.authoredLedger=fixture.ledger;
    }
    phase='build-final-late-night';const night=await build('dark','late-night');
    phase='measure-final-page-maps';const dayMap=await map(day,staged.configPath,'daytime'),nightMap=await map(night,staged.configPath,'late-night');
    phase='exact-final-comparison';const exactDiff=await compare(day,dayMap,'final-comparison');
    assert(read(exactDiff).readerFacingContentChanged===!retained,'Final comparison disagrees with fixture mode');
    const spec=read(path.join(toolkit,'handbook-spec.json'));[spec.page.widthPoints,spec.page.heightPoints]=edition.pageSizePoints;
    const governingSpec=save(path.join(output,'governing-spec.json'),spec);
    const screenshots=exists(path.join(staged.book,'screenshot-figures.json'))?['--screenshot-manifest',path.join(staged.book,'screenshot-figures.json'),'--book-root',staged.book]:[];
    phase='strict-pdf-validation';
    for(const [theme,pdf,pageMap] of [['daytime',day,dayMap],['late-night',night,nightMap]]) {
      const validation=path.join(output,theme+'-validation.json');await run(python,[path.join(scripts,'validate-pdf.py'),'--pdf',pdf,'--spec',governingSpec,'--profile','candidate','--page-map',pageMap,'--changelog-decision',decision,...screenshots,'--output',validation],'validate-'+theme);assert(read(validation).status==='passed','Strict validator did not pass');
    }
    phase='exact-pdf-pair-parity';const parityDirectory=path.join(output,'pair-parity');
    await run(python,[path.join(scripts,'validate_pdf_pair.py'),'--retained',day,'--candidate',night,...screenshots,'--output',parityDirectory],'pair-parity');
    phase='structural-appearance-audit';const appearance=path.join(output,'appearance.json');
    await run(python,[path.join(scripts,'audit-pdf-appearance.py'),'--retained',day,'--candidate',night,'--chapters',String(chapters),...screenshots,'--output',appearance],'appearance');
    phase='same-artifact-reader-build';const identity=await measureCandidatePdf(day);
    const candidateEvidence={lightValidation:path.join(output,'daytime-validation.json'),darkValidation:path.join(output,'late-night-validation.json'),editionDiff:exactDiff,changelogDecision:result.weeklyDecision??decision,changes:result.authoredLedger??path.join(output,'weekly-change-ledger.json'),...(retained?{retainedChangelogDecision:decision}:{})};
    result.candidateEvidence=candidateEvidence;
    const reader=await buildCandidateReader({id:edition.id,bookRoot:staged.book,output:path.join(output,'reader-build'),assetsDirectory:preflight.assetsDirectory,fontsDirectory:preflight.fontsDirectory,light:{pdf:day,pageMap:dayMap},dark:{pdf:night,pageMap:nightMap},parity:path.join(parityDirectory,'parity.json'),expected:{version:identity.version,date:identity.date,pages:identity.pages,sha256:identity.sha256},python,candidateEvidence,baselineManifest:edition.manifestPath});
    if(!retained) {
      phase='assert-body-note-survives-all-formats';
      for(const [theme,pdf] of [['daytime',day],['late-night',night]]) {
        await run('pdftotext',[pdf,'-'],'body-note-'+theme);
        assert(compact(fs.readFileSync(path.join(output,'logs/body-note-'+theme+'.log'),'utf8')).includes(fixtureNoteMarker),'Synthetic body note missing from '+theme+' PDF');
      }
      for(const file of [reader.reader,reader.markdown])assert(compact(fs.readFileSync(file,'utf8')).includes(fixtureNoteMarker),'Synthetic body note missing from reader/Markdown: '+file);
      result.bodyNoteCoverage='both-pdfs-reader-and-markdown-passed';
    }
    phase='protected-input-audit';
    for(const input of staged.inputs)assert(sha256(path.join(edition.bookRoot,input.path))===input.sourceSha256,'Canonical input changed: '+input.path);
    assert(sha256(edition.pdf)===edition.sha256,'Released PDF changed');
    Object.assign(result,{status:'passed',phase:'complete',identity:{version:identity.version,date:identity.date,pages:identity.pages,sha256:identity.sha256},pdfs:{daytime:day,lateNight:night},pageMaps:{daytime:dayMap,lateNight:nightMap},changelogDecision:decision,exactDiff,parity:path.join(parityDirectory,'parity.json'),appearance,reader:reader.reader,readerResult:path.join(output,'reader-build/reader-status.json'),protectedInputs:'passed',limitations:['Synthetic fixture only: no external research or production release approval.','Structural appearance checks are not human or cross-renderer visual acceptance.']});
  } catch(error) {
    Object.assign(result,{status:'failed',phase,error:error.message});fs.writeFileSync(path.join(output,'failure.log'),error.stack+'\n');
  }
  result.finishedAt=new Date().toISOString();save(statusFile,result);return result;
}

/** Extend a passed fresh Production integration into a same-source dark/reader proof.
 * The supplied integration is immutable. Only its copied test inputs are adapted.
 */
export async function testProductionFixtureReader({root,python,output,preflight,productionFixture,browser,playwrightModule}) {
  assert([root,python,output,productionFixture,browser,playwrightModule].every(value=>path.isAbsolute(value??'')),'Production fixture needs explicit absolute root/python/output/fixture/browser/module');
  root=fs.realpathSync(root);output=validateOutputLocation(root,output);fs.mkdirSync(output);
  const result={schemaVersion:1,id:'production-ai-engineering',status:'running',mode:'passed-fresh-production-integration-to-same-artifact-reader',fixtureOnly:true,publicationApproved:false,startedAt:new Date().toISOString()};
  const statusFile=path.join(output,'book-build-result.json');save(statusFile,result);
  const toolkit=path.join(root,'publish-evidence-backed-handbook'),scripts=path.join(toolkit,'scripts');
  const env={...process.env,PYTHONDONTWRITEBYTECODE:'1',HANDBOOK_PUBLISHING_TOOLKIT:toolkit};
  const run=(executable,args,name)=>execute(executable,args,{cwd:root,output,name,env});
  let phase='verify-fresh-production-integration';
  try {
    const integrationFile=path.join(productionFixture,'integration-results.json'),integration=read(integrationFile);
    assert(integration.status==='passed'&&integration.protectedInputsUnchanged===true,'Production integration did not pass');
    const changed=integration.fixtures.find(item=>item.fixture==='changed');
    const originalDay=path.join(productionFixture,'changed/daytime.pdf'),fixtureSource=path.join(productionFixture,'changed/build-source');
    assert(changed?.status==='passed'&&path.resolve(changed.pdf)===originalDay&&sha256(originalDay)===changed.sha256,'Production fixture artifact binding mismatch');
    const fixtureHashes={};
    const inspect=directory=>{for(const name of fs.readdirSync(directory)){const file=path.join(directory,name),stat=fs.lstatSync(file);assert(!stat.isSymbolicLink(),'Production fixture input is a symlink');if(stat.isDirectory())inspect(file);else if(stat.isFile())fixtureHashes[file]=sha256(file);}};
    inspect(fixtureSource);fixtureHashes[originalDay]=sha256(originalDay);fixtureHashes[integrationFile]=sha256(integrationFile);
    const edition=resolveApprovedEditions(root).find(item=>item.id===result.id);
    const staged=stageCandidate({root,edition,output:path.join(output,'staged')});verifyStaging(staged);
    phase='copy-test-only-production-source';
    fs.cpSync(path.join(fixtureSource,'handbook'),path.join(staged.book,'handbook'),{recursive:true});
    fs.copyFileSync(path.join(fixtureSource,'AI_ENGINEERING_FIELD_GUIDE.md'),path.join(staged.book,edition.source));
    const day=path.join(output,'daytime.pdf');fs.copyFileSync(originalDay,day,fs.constants.COPYFILE_EXCL);
    const identity=await measureCandidatePdf(day),config=read(path.join(fixtureSource,'pdf-config.json'));
    config.version=identity.version;config.date=identity.date;delete config.pages;delete config.authoring;
    config.releasedPdf=path.relative(staged.book,staged.baseline);config.releasedSha256=edition.sha256;config.baselineMode='content-edition';save(staged.configPath,config);
    save(path.join(output,'production-integration-binding.json'),{status:'passed',integration:integrationFile,integrationSha256:sha256(integrationFile),changed,measuredIdentity:identity,sourceHashes:fixtureHashes,originalFixtureModified:false,authoringRemovedOnlyFromCopy:true});
    phase='build-production-late-night';const night=path.join(output,'late-night.pdf');
    await run(process.execPath,[path.join(scripts,'build-pdf-variants.mjs'),'--book',staged.book,'--config',staged.configPath,'--theme','dark','--output',night,'--python',python,'--browser',browser,'--playwright-module',playwrightModule],'build-late-night');
    phase='measure-production-exact-page-maps';
    const maps={};
    for(const [theme,pdf] of [['daytime',day],['late-night',night]]) {
      maps[theme]=path.join(output,theme+'-page-map.json');await run(python,[path.join(scripts,'measure-page-map.py'),'--pdf',pdf,'--identity',staged.configPath,'--chapters','12','--output',maps[theme]],'map-'+theme);
    }
    phase='production-pdf-pair-parity';const parityDirectory=path.join(output,'pair-parity');
    await run(python,[path.join(scripts,'validate_pdf_pair.py'),'--retained',day,'--candidate',night,'--output',parityDirectory],'pair-parity');
    phase='production-structural-appearance';const appearance=path.join(output,'appearance.json');
    await run(python,[path.join(scripts,'audit-pdf-appearance.py'),'--retained',day,'--candidate',night,'--chapters','12','--output',appearance],'appearance');
    phase='production-exact-final-comparison';
    const approvedMap=path.join(output,'approved-page-map.json');
    await run(python,[path.join(scripts,'measure-page-map.py'),'--pdf',staged.baseline,'--identity',edition.configPath,'--chapters','12','--output',approvedMap],'map-approved');
    const comparison=path.join(output,'final-comparison');
    await run(python,[path.join(scripts,'compare-editions.py'),'--previous-pdf',staged.baseline,'--candidate-pdf',day,'--previous-source',path.join(edition.bookRoot,edition.source),'--candidate-source',path.join(staged.book,edition.source),'--previous-page-map',approvedMap,'--candidate-page-map',maps.daytime,'--output-dir',comparison],'final-comparison');
    const exactDiff=path.join(comparison,'edition-diff.json');assert(read(exactDiff).readerFacingContentChanged===true,'Changed Production synthetic content was not detected');
    phase='production-book-specific-validation';
    const validator=path.join(staged.book,'handbook/validate-pdf.py'),productionChangelog=path.join(staged.book,'handbook/changelog.json');
    const validationPaths={};
    for(const [theme,pdf] of [['light',day],['dark',night]]) {
      const worker=await run(python,[validator,pdf,'--theme',theme,'--changelog',productionChangelog],'production-validate-'+theme);
      validationPaths[theme]=save(path.join(output,theme+'-book-validation.json'),{schemaVersion:1,status:'passed',artifactSha256:sha256(pdf),pages:identity.pages,validator:{path:validator,sha256:sha256(validator)},log:{path:worker.log,sha256:sha256(worker.log)},workerReceipt:path.join(output,'logs/production-validate-'+theme+'.json'),workerAttempts:1,validatorContract:'unchanged-production-book-specific'});
    }
    const changelogDecision=save(path.join(output,'production-changelog-decision.json'),{schemaVersion:1,status:'passed',readerFacingContentChanged:true,includeChangelog:true,contract:'unchanged-production-multi-page',ledger:{path:productionChangelog,sha256:sha256(productionChangelog)},editionDiff:{path:exactDiff,sha256:sha256(exactDiff)},entryCount:read(productionChangelog).items.length});
    const candidateEvidence={mode:'production',lightValidation:validationPaths.light,darkValidation:validationPaths.dark,editionDiff:exactDiff,changelogDecision,productionChangelog};
    result.candidateEvidence=candidateEvidence;result.exactDiff=exactDiff;result.changelogDecision=changelogDecision;
    phase='production-same-artifact-reader';
    const reader=await buildCandidateReader({id:edition.id,bookRoot:staged.book,output:path.join(output,'reader-build'),assetsDirectory:preflight.assetsDirectory,fontsDirectory:preflight.fontsDirectory,light:{pdf:day,pageMap:maps.daytime},dark:{pdf:night,pageMap:maps['late-night']},parity:path.join(parityDirectory,'parity.json'),expected:{version:identity.version,date:identity.date,pages:identity.pages,sha256:identity.sha256},python,rawReader:path.join(staged.book,'handbook'),candidateEvidence,baselineManifest:edition.manifestPath});
    phase='protected-production-inputs';
    for(const [file,expected] of Object.entries(fixtureHashes))assert(sha256(file)===expected,'Original Production fixture changed: '+file);
    for(const input of staged.inputs)assert(sha256(path.join(edition.bookRoot,input.path))===input.sourceSha256,'Canonical Production input changed: '+input.path);
    assert(sha256(edition.pdf)===edition.sha256,'Released Production PDF changed');
    Object.assign(result,{status:'passed',phase:'complete',identity:{version:identity.version,date:identity.date,pages:identity.pages,sha256:identity.sha256},pdfs:{daytime:day,lateNight:night},pageMaps:{daytime:maps.daytime,lateNight:maps['late-night']},parity:path.join(parityDirectory,'parity.json'),appearance,reader:reader.reader,readerResult:path.join(output,'reader-build/reader-status.json'),protectedInputs:'passed',integration:integrationFile,limitations:['Production Daytime uses its separately passed book-specific integration validator and preserved historical changelog contract, not the other books\' single-page changelog decision.','No new research, release approval, perceptual or cross-renderer visual approval.']});
  } catch(error) {Object.assign(result,{status:'failed',phase,error:error.message});fs.writeFileSync(path.join(output,'failure.log'),error.stack+'\n');}
  result.finishedAt=new Date().toISOString();save(statusFile,result);return result;
}

/** Optional receipts are verified evidence of earlier preflight, never reused inputs. */
export async function testBookBuildPipeline({root,python,output,preflight,stagingReceipts=[],productionFixture,browser,playwrightModule}) {
  assert(path.isAbsolute(root??'')&&path.isAbsolute(python??'')&&path.isAbsolute(output??''),'Explicit absolute root/python/output required');
  root=fs.realpathSync(root);output=validateOutputLocation(root,output);
  const initialFingerprint=toolingFingerprint(root);
  const suppliedPreflight=preflight;
  const livePreflight=preflightCollection({root,python});
  if(preflight){assert(preflight.status==='passed'&&preflight.root===root&&preflight.python===python&&JSON.stringify(preflight.runtime)===JSON.stringify(livePreflight.runtime),'Stale/mismatched supplied preflight');for(const edition of livePreflight.editions)assert(preflight.editions.some(prior=>prior.id===edition.id&&prior.version===edition.version&&prior.date===edition.date&&prior.sha256===edition.sha256),'Supplied preflight approved edition is stale');}
  preflight=livePreflight;
  if(productionFixture){
    assert([productionFixture,browser,playwrightModule].every(value=>path.isAbsolute(value??'')),'Production fixture requires explicit browser and Playwright module paths');
    assert(fs.statSync(browser).isFile(),'Explicit Chromium executable is not a file');
    assert(fs.statSync(playwrightModule).isDirectory()&&fs.statSync(path.join(playwrightModule,'index.mjs')).isFile(),'PDF builder requires a Playwright module DIRECTORY containing index.mjs, not the entry file');
  }
  const editions=resolveApprovedEditions(root);
  const receipts=stagingReceipts.length?stagingReceipts:(suppliedPreflight?.staging??[]);
  assert(Array.isArray(receipts),'Optional staging receipts must be an array');
  for(const receipt of receipts){const edition=editions.find(e=>e.id===receipt.id);assert(receipt.protectedOrigin===edition?.bookRoot&&receipt.baselineSha256===edition.sha256,'Staging receipt origin or approved artifact mismatch');verifyStaging(receipt);}
  fs.mkdirSync(output);save(path.join(output,'preflight.json'),preflight);
  const startedAt=new Date().toISOString(),stamp=startedAt.replace(/[-:TZ.]/g,'').slice(0,14);
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(startedAt));
  const report={schemaVersion:1,kind:'fresh-book-build-pipeline-fixtures',status:'running',startedAt,root,python,output,toolingSha256:initialFingerprint,fixtureOnly:true,publicationApproved:false,productionFixture:productionFixture??null,books:[]};
  const reportPath=path.join(output,'book-build-pipeline.json');save(reportPath,report);
  for(const {id} of editions.filter(edition=>edition.id!=='production-ai-engineering')) {
    const result=await bookPipeline({root,python,edition:editions.find(e=>e.id===id),output:path.join(output,id),preflight,date,stamp});report.books.push(result);save(reportPath,report);
  }
  if(productionFixture){report.books.push(await testProductionFixtureReader({root,python,output:path.join(output,'production-ai-engineering'),preflight,productionFixture,browser,playwrightModule}));save(reportPath,report);}
  report.toolingUnchanged=toolingFingerprint(root)===initialFingerprint;
  report.status=report.books.every(book=>book.status==='passed')&&report.toolingUnchanged?'passed':'failed';report.finishedAt=new Date().toISOString();
  report.limitations=['Test-only synthetic editions are not a weekly evidence review or release recommendation.',...(productionFixture?[]:['Production integration was not requested; this report covers the resolved non-Production books only.']),'No perceptual/cross-renderer or browser approval is inferred from these structural fixture tests.'];
  save(reportPath,report);return {...report,report:reportPath};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2);const options={};
  for(let i=0;i<args.length;i+=2){assert(args[i]?.startsWith('--')&&args[i+1],'Expected --name value arguments');const key=args[i].slice(2);assert(['root','python','output','preflight','staging-receipts','production-fixture','browser','playwright-module'].includes(key),'Unknown argument '+key);options[key]=args[i+1];}
  const result=await testBookBuildPipeline({root:options.root,python:options.python,output:options.output,preflight:options.preflight?read(options.preflight):undefined,stagingReceipts:options['staging-receipts']?read(options['staging-receipts']):[],productionFixture:options['production-fixture'],browser:options.browser,playwrightModule:options['playwright-module']});
  console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='passed'?0:1;
}

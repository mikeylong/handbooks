#!/usr/bin/env node
/** Disposable orchestration contracts; never launches collection helpers. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {BOOK_IDS,preflightCollection,stageCandidate,verifyStaging,runPhaseOnce,resolveApprovedEditions,toolingFingerprint,requireFixtureReceipt,requireWireHttpBrowserProof,sha256,ownedPath,validateOutputLocation,validateFixtureProofs} from './lib/collection-runtime.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
const arg=name=>{const i=args.indexOf(name);if(i<0)throw Error(`Missing ${name}`);return args[i+1];};
const output=validateOutputLocation(root,arg('--output')),python=arg('--python');
const startedAt=new Date().toISOString(),initialFingerprint=toolingFingerprint(root);
fs.mkdirSync(output,{recursive:true});
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
const results=[];
const check=(name,fn)=>{try{fn();results.push({name,status:'passed'});}catch(error){results.push({name,status:'failed',error:error.stack});}};
const run=(name,command,argv,env={})=>{
 const r=spawnSync(command,argv,{encoding:'utf8',maxBuffer:16*1024*1024,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',HANDBOOK_PUBLISHING_TOOLKIT:path.join(root,'publish-evidence-backed-handbook'),...env}});
 fs.writeFileSync(path.join(output,name+'.log'),[r.stdout,r.stderr,r.error?.stack].filter(Boolean).join('\n'));
 assert.equal(r.status,0,`${name} failed; preserved log: ${path.join(output,name+'.log')}`);
};
let preflight;
check('all resolved public catalog/manifests, PDF bytes, dimensions, runtime pins and story adapters',()=>{preflight=preflightCollection({root,python});save(path.join(output,'preflight.json'),preflight);});
check('minimal isolated staging with local read-only current-edition baselines',()=>{
 assert(preflight);
 for(const edition of preflight.editions){const receipt=stageCandidate({root,edition,output:path.join(output,'staging',edition.id)});verifyStaging(receipt);assert(!fs.existsSync(path.join(receipt.book,'output/candidates')));const historicalInputs=receipt.inputs.filter(input=>input.path.startsWith('reader/editions/'));assert.deepEqual(historicalInputs.map(input=>input.path).sort(),receipt.retainedExerciseInputs.map(input=>input.path).sort());if(edition.id==='claude-design')assert.equal(historicalInputs.length,3);else assert(!fs.existsSync(path.join(receipt.book,'reader/editions')));assert.throws(()=>stageCandidate({root,edition,output:path.join(output,'staging',edition.id)}),/fresh/);}
});
check('exact-once guards preserve failures, block dependents, allow independent books',()=>{
 const directory=path.join(output,'phase-fixtures'),passed={status:'passed'};let calls=0;
 const failure=runPhaseOnce({directory,book:BOOK_IDS[0],phase:'evidence-check',prerequisites:[passed],worker:()=>{calls++;throw Error('Intentional evidence-fixture failure');}});
 assert.equal(failure.status,'failed');
 assert.throws(()=>runPhaseOnce({directory,book:BOOK_IDS[0],phase:'evidence-check',prerequisites:[passed],worker:()=>{calls++;return passed;}}),/EEXIST|fresh/);
 assert.throws(()=>runPhaseOnce({directory,book:BOOK_IDS[0],phase:'finalization',prerequisites:[failure],worker:()=>{calls++;return passed;}}),/prerequisite/);
 assert(!fs.existsSync(path.join(directory,BOOK_IDS[0],'finalization.json')),'A failed prerequisite must not consume finalization');
 const independent=runPhaseOnce({directory,book:BOOK_IDS[1],phase:'build',prerequisites:[passed],worker:()=>{calls++;return passed;}});
 assert.equal(independent.status,'passed');assert.equal(calls,2);assert.equal(read(path.join(directory,BOOK_IDS[0],'evidence-check.json')).attempts,1);
 assert.throws(()=>runPhaseOnce({directory,book:BOOK_IDS[0],phase:'finalization',worker:()=>passed}),/prerequisite/);
 assert.throws(()=>runPhaseOnce({directory,book:BOOK_IDS[0],phase:'finalization',prerequisites:[passed],worker:()=>passed}),/preflight missing/);
});
check('protected and redirected destinations are rejected before any mkdir',()=>{
 const canonicalBook=preflight?.editions[0].bookRoot??path.join(root,'production-ai-engineering');
 const canonical=path.join(canonicalBook,'must-not-create-fixture');assert(!fs.existsSync(canonical));assert.throws(()=>validateOutputLocation(root,canonical),/isolated/);assert(!fs.existsSync(canonical));
 const link=path.join(output,'redirected-output');fs.symlinkSync(canonicalBook,link);assert.throws(()=>validateOutputLocation(root,path.join(link,'must-not-create-fixture')),/symlink/);assert(!fs.existsSync(canonical));
});
check('candidate link and writable-baseline drift fail closed',()=>{
 const receipt=read(path.join(output,'staging',BOOK_IDS[1],'staging.json'));
 const link=path.join(receipt.book,'bad-canonical-link');fs.symlinkSync(preflight.editions[1].pdf,link);
 assert.throws(()=>verifyStaging(receipt),/link/);
 // The deliberately invalid staging copy remains intact. A second copy tests
 // writable baseline without deleting or repairing the failed fixture.
 const second=stageCandidate({root,edition:preflight.editions[1],output:path.join(output,'writable-baseline')});fs.chmodSync(second.baseline,0o644);assert.throws(()=>verifyStaging(second),/writable/);
 assert.throws(()=>ownedPath(receipt.book,'../../escape'),/escapes/);
});
check('catalog identity drift, stale hashes and duplicate books fail before worker start',()=>{
 const fake=path.join(output,'catalog-fixture');fs.mkdirSync(fake);
 const catalog={...read(path.join(root,'catalog.json')),books:preflight.editions.map(edition=>({...edition.catalogEntry,directory:edition.id})),approvedPublicEditions:Object.fromEntries(preflight.editions.map(edition=>[edition.id,edition.version]))};
 for(const edition of preflight.editions){
  const from=edition.bookRoot,to=path.join(fake,edition.id);fs.mkdirSync(to);
  for(const relative of ['release-manifest.json','pdf-config.json',path.relative(from,edition.pdf),path.relative(from,edition.configuredComparisonBaseline)]){const target=path.join(to,relative);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(from,relative),target);}
 }
 const file=path.join(fake,'catalog.json');save(file,catalog);assert.equal(resolveApprovedEditions(fake).length,BOOK_IDS.length);
 const wrong=structuredClone(catalog);wrong.books.find(b=>b.id===BOOK_IDS[0]).version='9.9.9';save(file,wrong);assert.throws(()=>resolveApprovedEditions(fake),/edition mismatch/);
 const duplicate=structuredClone(catalog);duplicate.books.push(duplicate.books.find(b=>b.id===BOOK_IDS[0]));save(file,duplicate);assert.throws(()=>resolveApprovedEditions(fake),/[Dd]uplicate/);
 const stale=structuredClone(catalog);stale.books.find(b=>b.id===BOOK_IDS[0]).pdfSha256='0'.repeat(64);save(file,stale);assert.throws(()=>resolveApprovedEditions(fake),/sha256 mismatch/);
 save(file,catalog);fs.appendFileSync(path.join(fake,BOOK_IDS[0],path.relative(preflight.editions[0].bookRoot,preflight.editions[0].pdf)),'intentional corrupt fixture');assert.throws(()=>resolveApprovedEditions(fake),/PDF hash mismatch/);
});
check('actual Production evidence/materializer/changelog contracts',()=>run('evidence-contracts',process.execPath,[path.join(root,'automation/test-evidence-contracts.mjs')],{HANDBOOK_TEST_PYTHON:python,HANDBOOK_CONTRACT_TEST_OUTPUT:output}));
check('actual Production importer consumes only the exact printed research-output handoff',()=>run('production-import-handoff',process.execPath,[path.join(root,'automation/test-production-import-handoff.mjs'),output]));
check('diagnostic browser routing can never authorize a real-HTTP collection review',()=>{
 assert.equal(requireWireHttpBrowserProof({status:'passed',transport:'tcp',wireHttpVerified:true}).status,'passed');
 for(const report of [{status:'diagnostic-passed',transport:'playwright-route',wireHttpVerified:false},{status:'passed',transport:'playwright-route',wireHttpVerified:true},{status:'passed',transport:'tcp',wireHttpVerified:false},{status:'failed',transport:'tcp',wireHttpVerified:true},{status:'passed'}])assert.throws(()=>requireWireHttpBrowserProof(report),/Real TCP HTTP/);
});
check('browser transport refuses redirects, unpinned bytes, remote origins and dishonest HTTP scope',()=>run('browser-transport',process.execPath,[path.join(root,'automation/test-browser-transport.mjs'),'--output',path.join(output,'browser-transport-regressions')]));
check('independent prose and visual evidence for weekly editions', () => run('weekly-review', process.execPath, ['--test', path.join(root, 'automation/test-verify-weekly-review.mjs')]));
check('pre-PR validation rejects extra reader groups and missing or different committed PDFs',()=>run('release-before-pr',process.execPath,['--test',path.join(root,'automation/test-release-before-pr.mjs')]));
check('legacy measured-map regression contracts (all-public geometry checked separately by preflight)',()=>run('measured-page-maps',python,[path.join(root,'publish-evidence-backed-handbook/scripts/test-measured-page-map.py'),'--collection-root',root,'--output',path.join(output,'measured-maps')]));
check('shallow, missing or stale fixture receipts cannot authorize the next run',()=>{
 assert.throws(()=>requireFixtureReceipt(root,{status:'passed'}),/Full pipeline/);
 assert.throws(()=>requireFixtureReceipt(root,{status:'passed',kind:'collection-pipeline-fixtures',toolingSha256:'0'.repeat(64)}),/stale/);
 assert.throws(()=>requireFixtureReceipt(root,{status:'passed',kind:'collection-pipeline-fixtures',toolingSha256:toolingFingerprint(root),gates:{}}),/gate missing/);
 assert.throws(()=>validateFixtureProofs({}),/proof/);
 const fake=path.join(output,'fake-proof.json');save(fake,{status:'passed'});
 const proofs=Object.fromEntries(['productionPdf','sharedPdf','bookBuild','readers','browser','crossRenderer','protectedInputs','package','artifactInventory'].map(key=>[key,{path:fake,sha256:sha256(fake)}]));
 assert.throws(()=>validateFixtureProofs(proofs),/coverage|inventory/);
 fs.appendFileSync(fake,'\n');assert.throws(()=>validateFixtureProofs(proofs),/changed/);
 fs.renameSync(fake,path.join(output,'missing-proof-preserved.json'));assert.throws(()=>validateFixtureProofs(proofs),/missing/);
});

const proofs={},gates={staging:'passed',identity:'passed',evidence:'passed',pageMaps:'passed'};
// Expensive end-to-end fixture proofs are explicit, preserved, exact-file-bound
// inputs. Static preflight alone never produces a full pipeline receipt.
if(args.includes('--proofs'))check('complete retained end-to-end proof bundle',()=>{
 const supplied=read(path.resolve(arg('--proofs')));
 assert.equal(supplied.toolingSha256,initialFingerprint,'Proof bundle is stale for the current tooling/input contract');
 validateFixtureProofs(supplied.proofs,{root,toolingSha256:initialFingerprint});
 for(const key of ['productionPdf','sharedPdf','bookBuild','readers','browser','crossRenderer','protectedInputs','package','artifactInventory']){
  const input=supplied.proofs[key];assert(input&&path.isAbsolute(input.path)&&/^[a-f0-9]{64}$/.test(input.sha256),`${key}: explicit proof/hash required`);
  assert.equal(sha256(input.path),input.sha256,`${key}: proof hash drift`);
  const report=read(input.path);assert.equal(report.status,'passed',`${key}: proof not passed`);
  proofs[key]={...input};
  if(key==='productionPdf'){assert(report.protectedInputsUnchanged);assert.equal(report.fixtures.length,2);assert.deepEqual(report.fixtures.map(f=>f.fixture).sort(),['changed','unchanged']);}
  if(key==='readers')for(const id of BOOK_IDS)assert(report.results.some(r=>r.name===id+' real candidate assembly'&&r.status==='passed'),`${id}: reader fixture missing`);
 }
 gates.readers='passed';gates.bookBuild='passed';gates.changedAndUnchangedPdf='passed';gates.protectedInputs='passed';
});
check('tooling and governing inputs stayed frozen throughout this fixture suite',()=>assert.equal(toolingFingerprint(root),initialFingerprint,'Tooling/input drift during tests; preserve failure and start a fresh fixture'));
const allPassed=results.every(row=>row.status==='passed');
const report={schemaVersion:1,kind:args.includes('--proofs')?'collection-pipeline-fixtures':'collection-core-fixtures',status:allPassed?'passed':'failed',startedAt,finishedAt:new Date().toISOString(),root,output,toolingSha256:initialFingerprint,results,gates,proofs,publicationApproved:false,collectionReviewStarted:false,limitations:['Fixture results do not constitute live research, candidate readiness, a synchronized collection, or publication approval. A future collection still requires all per-book evidence and proof gates.']};
save(path.join(output,'pipeline-results.json'),report);
console.log(JSON.stringify({status:report.status,kind:report.kind,receipt:path.join(output,'pipeline-results.json'),checks:results.length,failures:results.filter(r=>r.status!=='passed')},null,2));
if(!allPassed)process.exitCode=1;

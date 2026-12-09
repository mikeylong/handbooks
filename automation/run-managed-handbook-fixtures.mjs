#!/usr/bin/env node
/** Fixed managed-Linux fixture entrypoint. Runs original assertions, never publishes. */
import './lib/managed-review-scope.mjs';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {testBookBuildPipeline} from './test-book-build-pipeline.mjs';
import {testCandidateBrowsers} from './test-candidate-browsers.mjs';
import {testCandidateReaders} from '../publish-evidence-backed-handbook/scripts/test-candidate-reader.mjs';
import {preflightCollection,toolingFingerprint,sha256} from './lib/collection-runtime.mjs';
import {compactReaderFixtureEvidence} from './lib/compact-reader-fixture-evidence.mjs';
import {restoreArtwork} from './lib/fixture-artwork.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=path.join(root,'automation/validation/managed-fixtures');
const exported=process.env.HANDBOOK_MANAGED_OUTPUT,python=process.env.HANDBOOK_TEST_PYTHON,browser=process.env.HANDBOOK_BROWSER_BIN,pw=process.env.HANDBOOK_PLAYWRIGHT_MODULE;
const input=JSON.parse(fs.readFileSync(path.join(root,'managed-inputs.json'))),read=p=>JSON.parse(fs.readFileSync(p)),save=(p,v)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n');};
if(process.platform!=='linux'||!exported||!python||!browser||!pw)throw Error('Fixed handbook job requires managed Linux runtime');
if(fs.existsSync(out))throw Error('Fresh fixture output required');fs.mkdirSync(out,{recursive:true});
const restored = restoreArtwork(root, input);
save(path.join(out, 'restored-artwork.json'), {status: 'passed', restored});
const started=toolingFingerprint(root),results=[];
if(started!==input.toolingSha256)throw Error('Managed frozen inputs do not match the host logical source fingerprint');
const run=(name,cmd,args)=>{const log=path.join(out,name+'.log');if(fs.existsSync(log))throw Error('Phase already claimed');const r=spawnSync(cmd,args,{cwd:root,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},encoding:'utf8',maxBuffer:32*1024*1024});fs.writeFileSync(log,(r.stdout??'')+(r.stderr??''));const row={name,status:r.status===0?'passed':'failed',exitCode:r.status,log};results.push(row);save(path.join(out,'progress.json'),results);return row;};
let build,readers,browsers,error;
try{
 save(path.join(out,'static-preflight.json'),preflightCollection({root,python}));
 const production=run('production-pdf',python,[path.join(root,'production-ai-engineering/scripts/test-weekly-pdf-integration.py'),'--browser',browser,'--playwright-module',pw,'--output',path.join(out,'production-pdf')]);
 const generic=run('shared-pdf-build',python,[path.join(root,'publish-evidence-backed-handbook/scripts/build-pdf-fixtures.py'),'--browser',browser,'--playwright-module',pw,'--output',path.join(out,'shared-pdf')]);
 if(generic.status==='passed')run('shared-pdf-validation',python,[path.join(root,'publish-evidence-backed-handbook/scripts/test-pdf-runtime.py'),'--fixtures',path.join(out,'shared-pdf'),'--output',path.join(out,'shared-runtime')]);
 if(production.status==='passed'){
  build=await testBookBuildPipeline({root,python,output:path.join(out,'book-build'),productionFixture:path.join(out,'production-pdf'),browser,playwrightModule:pw});
  results.push({name:'book-build',status:build.status,path:build.report});
  if(build.status==='passed'){
   const pre=read(path.join(out,'book-build/preflight.json'));
   const books=build.books.map(b=>({id:b.id,bookRoot:path.join(out,'book-build',b.id,'staged/book'),python,assetsDirectory:pre.assetsDirectory,fontsDirectory:pre.fontsDirectory,light:{pdf:b.pdfs.daytime,pageMap:b.pageMaps.daytime},dark:{pdf:b.pdfs.lateNight,pageMap:b.pageMaps.lateNight},parity:b.parity,expected:b.identity,candidateEvidence:b.candidateEvidence,baselineManifest:path.join(root,b.id,'release-manifest.json'),...(b.id==='production-ai-engineering'?{rawReader:path.join(out,'book-build',b.id,'staged/book/handbook')}:{})}));
   readers=await testCandidateReaders({outputParent:path.join(out,'reader-tests'),books});results.push({name:'readers',status:readers.status,path:path.join(readers.output,'test-results.json')});
   browsers=await testCandidateBrowsers({playwrightModule:path.join(pw,'index.mjs'),browser,bookBuildReport:build.report,output:path.join(out,'browser'),transport:'tcp',executionContext:'manager-owned Linux handbooks profile; sandbox enforced by managed launch instrumentation'});results.push({name:'browser',status:browsers.status,path:path.join(out,'browser/browser-results.json')});
  }
 }
 run('portable-package',python,[path.join(root,'publish-evidence-backed-handbook/scripts/validate-package.py'),'--output',path.join(out,'portable-package-validation.json')]);
}catch(e){error=e.stack;fs.writeFileSync(path.join(out,'failure.log'),error);}
finally{
 const report={kind:'managed-handbook-fixture-components',status:!error&&results.length>=6&&results.every(r=>r.status==='passed')?'passed':'failed',results,error,sourceToolingSha256:started,toolingUnchanged:toolingFingerprint(root)===started,publicationApproved:false,fixtureOnly:true,root,output:out};save(path.join(out,'managed-results.json'),report);
 // Export bounded generated proofs, including failed evidence, without dependency caches.
 const target=path.join(exported,'handbook-fixtures'),links=[];
 // Negative reader fixtures deliberately create links. Preserve their exact
 // metadata as evidence without exporting live redirects or duplicating 4 GiB.
 const seal=dir=>{for(const name of fs.readdirSync(dir)){const p=path.join(dir,name),stat=fs.lstatSync(p);if(stat.isSymbolicLink()){links.push({path:path.relative(out,p),target:fs.readlinkSync(p),mode:stat.mode});fs.unlinkSync(p);}else if(stat.isDirectory()){if(['node_modules','__pycache__','.cache','.git','toolchain'].includes(name))throw Error('Runtime/cache directory in generated proof: '+p);seal(p);}}};
 seal(out);save(path.join(out,'serialized-negative-fixture-links.json'),{kind:'negative-fixture-link-metadata',links,targetsTouched:false});
 compactReaderFixtureEvidence(out,report.status==='passed');fs.renameSync(out,target);
 console.log(JSON.stringify({status:report.status,results,output:out,exported:target,error},null,2));if(report.status!=='passed')process.exitCode=1;
}

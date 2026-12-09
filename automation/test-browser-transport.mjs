#!/usr/bin/env node
/** Bounded security/scope regressions. Does not launch a collection or helper. */
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,symlink,lstat} from 'node:fs/promises';
import {resolve,dirname,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {createBrowserTransport,resolveSiteResponse} from './lib/browser-transport.mjs';
import {validateOutputLocation} from './lib/collection-runtime.mjs';
import {checkReaderFallbacks} from '../publish-evidence-backed-handbook/scripts/reader-browser-check.mjs';
import {browserExecutionProvenance,testCandidateBrowsers} from './test-candidate-browsers.mjs';

const args=process.argv.slice(2);
assert(args.length===2&&args[0]==='--output'&&isAbsolute(args[1]),'Usage: test-browser-transport.mjs --output /absolute/new-validation-directory');
const root=resolve(import.meta.dirname,'..'),output=validateOutputLocation(root,args[1]);
await mkdir(output);const startedAt=new Date().toISOString(),tests=[];
await writeFile(resolve(output,'claim.json'),JSON.stringify({kind:'browser-transport-regressions',status:'running',attempts:1,startedAt},null,2)+'\n',{flag:'wx'});
const check=async(name,fn)=>{try{await fn();tests.push({name,status:'passed'});}catch(error){tests.push({name,status:'failed',error:error.stack});}};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const site=resolve(output,'site');await mkdir(resolve(site,'book'),{recursive:true});
await writeFile(resolve(site,'index.html'),'<title>test-only candidate gallery</title>');
await writeFile(resolve(site,'book/index.html'),'<title>test-only candidate reader</title>');
await writeFile(resolve(site,'book/edition.pdf'),Buffer.from('%PDF-1.4\nsynthetic test bytes only\n'));
await writeFile(resolve(site,'book/edition.md'),'# Synthetic transport regression only\n');
const t=await createBrowserTransport({site,mode:'playwright-route'}),pins=new Map(Object.entries(t.pins));
await check('explicit diagnostic scope cannot claim wire HTTP',async()=>{assert.equal(t.mode,'playwright-route');assert.equal(t.wireHttpVerified,false);assert.match(t.evidenceScope,/no TCP.*wire HTTP/);});
await check('unknown transport rejected before serving',()=>assert.rejects(createBrowserTransport({site,mode:'auto-fallback'}),/Unknown/));
await check('query-bearing directory route resolves exact pinned index',async()=>{const r=await resolveSiteResponse({site,pins,url:t.origin+'/book/?theme=dark'});assert.equal(r.file,resolve(site,'book/index.html'));assert.equal(r.sha256,hash(await readFile(r.file)));assert.equal(r.headers['content-type'],'text/html; charset=utf-8');});
await check('PDF bytes and MIME preserved',async()=>{const r=await resolveSiteResponse({site,pins,url:t.origin+'/book/edition.pdf'});assert.equal(r.headers['content-type'],'application/pdf');assert.equal(r.sha256,hash(r.body));assert.equal(r.bytes,r.body.length);});
await check('Markdown bytes and MIME preserved',async()=>{const r=await resolveSiteResponse({site,pins,url:t.origin+'/book/edition.md'});assert.equal(r.headers['content-type'],'text/markdown; charset=utf-8');assert.equal(r.sha256,hash(r.body));});
await check('HEAD cannot leak a response body',async()=>{const r=await resolveSiteResponse({site,pins,url:t.origin+'/book/edition.pdf',method:'HEAD'});assert.equal(r.body.length,0);assert(r.bytes>0);});
await check('unsafe request method rejected',()=>assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/book/edition.pdf',method:'POST'}),/Unsupported/));
await check('encoded parent traversal rejected',()=>assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/%2e%2e%2fprivate.txt'}),/escapes/));
await check('encoded backslash rejected',()=>assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/book%5cedition.pdf'}),/Invalid/));
await check('unpinned new files rejected',async()=>{await writeFile(resolve(site,'unlisted.txt'),'not in frozen inventory');await assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/unlisted.txt'}),/frozen regular file/);});
await check('file symlink rejected',async()=>{await symlink(resolve(site,'book/edition.md'),resolve(site,'redirect.md'));await assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/redirect.md'}),/frozen regular file/);});
await check('site symlink rejected at initialization',async()=>{const linked=resolve(output,'site-link');await symlink(site,linked);await assert.rejects(createBrowserTransport({site:linked,mode:'playwright-route'}),/non-redirecting/);});
await check('site tree symlink rejected while pinning',()=>assert.rejects(createBrowserTransport({site,mode:'playwright-route'}),/symbolic link/));
await check('changed pinned bytes rejected',async()=>{await writeFile(resolve(site,'book/edition.md'),'# Changed bytes');await assert.rejects(resolveSiteResponse({site,pins,url:t.origin+'/book/edition.md'}),/changed/);});
let handler;await t.initializeContext({route:async(pattern,fn)=>{assert.equal(pattern,'**/*');handler=fn;}});
const invoke=async(url,method='GET')=>{let record;await handler({request:()=>({url:()=>url,method:()=>method}),fulfill:async value=>{record={action:'fulfill',...value};},abort:async reason=>{record={action:'abort',reason};},continue:async()=>{record={action:'continue'};}});return record;};
await check('same-origin pinned request fulfilled without network continuation',async()=>{const r=await invoke(t.origin+'/book/edition.pdf');assert.equal(r.action,'fulfill');assert.equal(r.status,200);assert.equal(hash(r.body),pins.get(resolve(site,'book/edition.pdf')).sha256);});
await check('remote origin blocked instead of network continuation',async()=>{const r=await invoke('https://example.invalid/external.css');assert.equal(r.action,'abort');assert.equal(t.blocked.length,1);});
await check('data URL remains local',async()=>{assert.equal((await invoke('data:text/plain,test')).action,'continue');});
await check('stale bytes produce recorded 404, not unstamped success',async()=>{const r=await invoke(t.origin+'/book/edition.md');assert.equal(r.action,'fulfill');assert.equal(r.status,404);assert.match(t.failures.at(-1).error,/changed/);});
await check('routed identity uses browser fetch, never APIRequestContext',async()=>{let called=false;const expected={status:200,mime:'application/pdf',sha256:'fixture',bytes:123};const r=await t.fetchIdentity({page:{evaluate:async(fn,url)=>{called=true;assert.equal(url,t.origin+'/book/edition.pdf');return expected;}},context:{request:{get:()=>{throw Error('Unrouted APIRequestContext used');}}},url:t.origin+'/book/edition.pdf'});assert(called);assert.deepEqual(r,{...expected,wireHttpVerified:false});});
await t.close();
const fallbackContext=({events,purpose,fail=false})=>({
 async route(){},async addInitScript(){events.push(purpose+':init-script');},
 async newPage(){events.push(purpose+':page');return {
  async goto(){if(fail)throw Error('Deliberate navigation failure');},
  locator(){return {count:async()=>0,first(){return this;},click:async()=>{}};},
  async emulateMedia(){},async waitForTimeout(){},
  async evaluate(fn){const text=String(fn);if(text.includes('themeScriptAbsent'))return {overflow:false,themeScriptAbsent:true};if(text.includes('dataset.theme'))return 'dark';return false;}
 };},async close(){events.push(purpose+':context-close');}
});
await check('fallback factory isolates all three contexts and initializes transport before pages',async()=>{
 const events=[],leases=[];
 const page={context:()=>({browser:()=>({newContext:()=>{throw Error('Shared single-process browser reused');}})})};
 const results=await checkReaderFallbacks(page,[t.origin+'/book/'],{
  initializeContext:async context=>{events.push(context.purpose+':transport');},
  createContext:async(options,{purpose})=>{assert.equal(options.serviceWorkers,'block');const context=fallbackContext({events,purpose});context.purpose=purpose;leases.push(purpose);return {context,close:async()=>{await context.close();events.push(purpose+':browser-close');}};}
 });
 assert.equal(results.length,3);assert.deepEqual(leases,['no-js-light','no-js-dark','blocked-storage']);
 for(const purpose of leases){assert(events.indexOf(purpose+':transport')<events.indexOf(purpose+':page'));assert(events.includes(purpose+':browser-close'));}
});
await check('fallback navigation failure disposes its isolated process lease',async()=>{
 const events=[],page={context:()=>({browser:()=>({})})};
 await assert.rejects(checkReaderFallbacks(page,[t.origin+'/book/'],{createContext:async(options,{purpose})=>{const context=fallbackContext({events,purpose,fail:true});return {context,close:async()=>{await context.close();events.push('browser-closed');}};}}),/Deliberate navigation failure/);
 assert(events.includes('browser-closed'));assert.equal(events.filter(value=>value==='browser-closed').length,1);
});
await check('default fallback caller still uses and closes supplied browser contexts',async()=>{
 const events=[];let count=0;
 const browser={newContext:async options=>fallbackContext({events,purpose:'default-'+count++})};
 const results=await checkReaderFallbacks({context:()=>({browser:()=>browser})},[t.origin+'/book/']);
 assert.equal(results.length,3);assert.equal(count,3);assert.equal(events.filter(value=>value.endsWith(':context-close')).length,3);
});
await check('execution provenance defaults to unspecified without assumed sandbox or approval',async()=>{
 const p=await browserExecutionProvenance();assert.equal(p.callerDeclaredContext,'unspecified');assert.equal(p.declarationSource,'unspecified');assert.equal(p.hostSandboxVerifiedByWorker,false);assert.equal(p.approvalVerifiedByWorker,false);assert.equal(p.capabilityReceipt,undefined);assert.match(p.scope,/not worker-verified/);
});
await check('explicit execution context remains caller-declared even when it names approval',async()=>{
 const context='Command-specific approved outer execution; native restricted sandbox asserted by caller';
 const p=await browserExecutionProvenance({executionContext:context});assert.equal(p.callerDeclaredContext,context);assert.equal(p.declarationSource,'caller-declared');assert.equal(p.hostSandboxVerifiedByWorker,false);assert.equal(p.approvalVerifiedByWorker,false);
});
await check('empty multiline control nonstring and oversized execution declarations rejected',async()=>{
 for(const executionContext of ['', '  ', 'outer\ninner', 'outer\u0000inner', 'outer\u007finner', 42, null, 'x'.repeat(2049)])await assert.rejects(browserExecutionProvenance({executionContext}),/single-line caller declaration/);
});
const capabilityReceipt=resolve(output,'synthetic-capability-receipt.json');
const capabilityBytes=Buffer.from(JSON.stringify({schemaVersion:1,kind:'synthetic-unit-capability-receipt',status:'passed',transport:'tcp',wireHttpVerified:true,publicationApproved:false})+'\n');
await writeFile(capabilityReceipt,capabilityBytes,{flag:'wx'});const capabilityReceiptSha256=hash(capabilityBytes);
await check('capability receipt path and exact digest required together',async()=>{
 await assert.rejects(browserExecutionProvenance({capabilityReceipt}),/supplied together/);await assert.rejects(browserExecutionProvenance({capabilityReceiptSha256}),/supplied together/);
});
await check('capability receipt rejects relative paths and malformed digest',async()=>{
 await assert.rejects(browserExecutionProvenance({capabilityReceipt:'relative.json',capabilityReceiptSha256}),/absolute path/);
 for(const digest of ['bad',capabilityReceiptSha256.toUpperCase(),42])await assert.rejects(browserExecutionProvenance({capabilityReceipt,capabilityReceiptSha256:digest}),/exact lowercase digest/);
});
await check('exact capability receipt binds bytes without approving or attesting current worker',async()=>{
 const p=await browserExecutionProvenance({capabilityReceipt,capabilityReceiptSha256});assert.equal(p.declarationSource,'unspecified');assert.equal(p.capabilityReceipt.path,capabilityReceipt);assert.equal(p.capabilityReceipt.sha256,capabilityReceiptSha256);assert.equal(p.capabilityReceipt.bytes,capabilityBytes.length);assert.equal(p.capabilityReceipt.receiptIntegrityVerified,true);assert.equal(p.capabilityReceipt.kind,'synthetic-unit-capability-receipt');assert.equal(p.capabilityReceipt.status,'passed');assert.equal(p.approvalVerifiedByWorker,false);assert.equal(p.hostSandboxVerifiedByWorker,false);assert.match(p.capabilityReceipt.scope,/does not approve, attest, or establish sandbox/);
});
await check('mismatched capability receipt digest rejected',()=>assert.rejects(browserExecutionProvenance({capabilityReceipt,capabilityReceiptSha256:'0'.repeat(64)}),/SHA256 mismatch/));
await check('capability receipt file and ancestor symlinks rejected',async()=>{
 const linked=resolve(output,'capability-link.json');await symlink(capabilityReceipt,linked);await assert.rejects(browserExecutionProvenance({capabilityReceipt:linked,capabilityReceiptSha256}),/non-redirecting/);
 const ancestor=resolve(output,'receipt-directory-link');await symlink(output,ancestor);await assert.rejects(browserExecutionProvenance({capabilityReceipt:resolve(ancestor,'synthetic-capability-receipt.json'),capabilityReceiptSha256}),/non-redirecting/);
});
await check('capability receipt nonregular JSON values and malformed JSON rejected',async()=>{
 await assert.rejects(browserExecutionProvenance({capabilityReceipt:site,capabilityReceiptSha256}),/non-redirecting regular file/);
 for(const [name,content]of [['array','[]'],['null','null'],['malformed','{']]){const path=resolve(output,'invalid-receipt-'+name+'.json'),bytes=Buffer.from(content);await writeFile(path,bytes,{flag:'wx'});await assert.rejects(browserExecutionProvenance({capabilityReceipt:path,capabilityReceiptSha256:hash(bytes)}));}
});
await check('failed receipt status stays failed and cannot authorize the current worker',async()=>{
 const path=resolve(output,'synthetic-failed-capability-receipt.json'),bytes=Buffer.from(JSON.stringify({kind:'synthetic-failed-capability',status:'failed'}));await writeFile(path,bytes,{flag:'wx'});
 const p=await browserExecutionProvenance({capabilityReceipt:path,capabilityReceiptSha256:hash(bytes)});assert.equal(p.capabilityReceipt.status,'failed');assert.equal(p.callerDeclaredContext,'unspecified');assert.equal(p.approvalVerifiedByWorker,false);assert.equal(p.hostSandboxVerifiedByWorker,false);
});
await check('provenance validation precedes worker output claim and browser launch',async()=>{
 const rejectedOutput=resolve(output,'invalid-provenance-worker-output');
 await assert.rejects(testCandidateBrowsers({playwrightModule:resolve(output,'absent-playwright.mjs'),browser:resolve(output,'absent-browser'),bookBuildReport:resolve(output,'absent-build-report.json'),output:rejectedOutput,executionContext:'invalid\ncontext'}),/single-line caller declaration/);
 await assert.rejects(lstat(rejectedOutput),error=>error.code==='ENOENT');
});
await check('browser source no longer asserts managed no-escalation execution',async()=>{
 const source=await readFile(resolve(root,'automation/test-candidate-browsers.mjs'),'utf8');assert(!source.includes("hostSandbox:'managed; no escalation'"));assert(!source.includes("launchProfile='managed-"));assert(source.includes('callerDeclaredExecutionContext:executionProvenance.callerDeclaredContext'));assert(source.includes("'--execution-context':'executionContext'"));
});
await check('provenance checks preserve original receipt bytes',async()=>assert.deepEqual(await readFile(capabilityReceipt),capabilityBytes));
const report={schemaVersion:1,kind:'browser-transport-regressions',status:tests.every(test=>test.status==='passed')?'passed':'failed',startedAt,finishedAt:new Date().toISOString(),tests,publicationApproved:false,collectionReviewStarted:false,wireHttpVerified:false,limitations:['Mock request regressions test path, pin and scope handling; actual browser interaction/download proof is a separate fresh worker.','Execution provenance tests bind declarations and receipt bytes only; no approval, sandbox, browser, or HTTP capability is established.','Deliberately invalid fixture inputs remain in this output for diagnosis.']};
await writeFile(resolve(output,'transport-tests.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report,null,2));if(report.status!=='passed')process.exitCode=1;

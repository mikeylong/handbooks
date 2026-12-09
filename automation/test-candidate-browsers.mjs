#!/usr/bin/env node
/** Headless browser proof bound to one complete, freshly built all-public report. */
import {readFile, writeFile, mkdir, lstat, readdir, realpath, open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve, relative, isAbsolute} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {BOOK_IDS, toolingFingerprint, validateOutputLocation} from './lib/collection-runtime.mjs';
import {checkReaderBrowser, checkReaderFallbacks} from '../publish-evidence-backed-handbook/scripts/reader-browser-check.mjs';
import {checkCoverActionLayout} from '../publish-evidence-backed-handbook/scripts/pdf-browser-check.mjs';
import {resolvePdfVariants} from '../publish-evidence-backed-handbook/scripts/pdf-downloads.mjs';
import {createBrowserTransport} from './lib/browser-transport.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const save=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n');
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const inside=(parent,child)=>{const p=relative(parent,child);return p===''||(!p.startsWith('..')&&!isAbsolute(p));};
export const MANAGED_BROWSER_ARGS=Object.freeze(['--single-process','--no-zygote','--disable-background-networking','--disable-component-update','--disable-default-apps','--disable-gpu','--disable-sync','--metrics-recording-only','--no-first-run']);

/** Record declarations, not an inference about the caller's approval or OS sandbox. */
export async function browserExecutionProvenance({executionContext='unspecified',capabilityReceipt,capabilityReceiptSha256}={}) {
 assert(typeof executionContext==='string'&&executionContext.trim().length>0&&executionContext.length<=2048&&!/[\u0000-\u001f\u007f]/.test(executionContext),'Execution context must be a nonempty single-line caller declaration');
 const provenance={callerDeclaredContext:executionContext,declarationSource:executionContext==='unspecified'?'unspecified':'caller-declared',hostSandboxVerifiedByWorker:false,approvalVerifiedByWorker:false,scope:'Execution context is caller-declared, not worker-verified. Browser launch flags do not establish the outer approval status, host sandbox policy, or OS-wide outbound-network restrictions.'};
 assert((capabilityReceipt===undefined)===(capabilityReceiptSha256===undefined),'Capability receipt path and SHA256 must be supplied together');
 if(capabilityReceipt!==undefined) {
  assert(typeof capabilityReceipt==='string'&&isAbsolute(capabilityReceipt),'Capability receipt must be an explicit absolute path');
  assert(typeof capabilityReceiptSha256==='string'&&/^[a-f0-9]{64}$/.test(capabilityReceiptSha256),'Capability receipt SHA256 must be an exact lowercase digest');
  assert(await realpath(capabilityReceipt)===resolve(capabilityReceipt)&&(await lstat(capabilityReceipt)).isFile(),'Capability receipt must be a non-redirecting regular file');
  const handle=await open(capabilityReceipt,constants.O_RDONLY|constants.O_NOFOLLOW);
  let bytes;
  try {const info=await handle.stat();assert(info.isFile()&&info.size<=1024*1024,'Capability receipt must be a regular JSON file of at most 1 MiB');bytes=await handle.readFile();}
  finally {await handle.close();}
  assert(hash(bytes)===capabilityReceiptSha256,'Capability receipt SHA256 mismatch');
  const receipt=JSON.parse(bytes.toString('utf8'));
  assert(receipt&&typeof receipt==='object'&&!Array.isArray(receipt),'Capability receipt must contain a JSON object');
  provenance.capabilityReceipt={path:resolve(capabilityReceipt),sha256:capabilityReceiptSha256,bytes:bytes.length,kind:receipt.kind??null,status:receipt.status??null,receiptIntegrityVerified:true,scope:'Exact receipt bytes only. The receipt describes its own invocation and does not approve, attest, or establish sandbox restrictions for this browser worker.'};
 }
 return provenance;
}

async function componentInputs(file=fileURLToPath(import.meta.url),records={}) {
 if(records[file])return records;
 const bytes=await readFile(file),source=bytes.toString('utf8');records[file]={sha256:hash(bytes),bytes:bytes.length};
 for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) {
  if(match[1].startsWith('.'))await componentInputs(fileURLToPath(new URL(match[1],pathToFileURL(file))),records);
 }
 return records;
}

async function regularOwnedFile(root,path) {
 assert(isAbsolute(path??''),'Expected explicit absolute fixture file');
 const actual=await realpath(path);
 assert(actual===resolve(path)&&inside(root,actual),'Fixture file is redirected or outside its build report: '+path);
 assert((await lstat(actual)).isFile(),'Expected regular fixture file: '+path);
 return actual;
}

async function snapshotSite(site,entries) {
 for(const name of (await readdir(site)).sort()) {
  const path=resolve(site,name),info=await lstat(path);
  assert(!info.isSymbolicLink(),'Reader output contains a link back to input data: '+path);
  if(info.isDirectory())await snapshotSite(path,entries);
  else {assert(info.isFile(),'Unsupported reader output file kind: '+path);entries[path]={sha256:hash(await readFile(path)),bytes:info.size};}
 }
}

async function bindBooks(report) {
 const fixture=report.kind==='fresh-book-build-pipeline-fixtures'&&report.fixtureOnly===true;
 const editorial=report.kind==='fresh-collection-candidate-build'&&report.fixtureOnly===false&&typeof report.cycleId==='string'&&/^[a-f0-9]{64}$/.test(report.ledgerSha256??'')&&report.preflight?.status==='passed';
 assert((fixture||editorial)&&report.status==='passed','A completed passed fresh book-build report is required; running or failed workers cannot be retried here');
 assert(report.publicationApproved===false,'Only unpublished build reports are allowed');
 const buildRoot=await realpath(report.output),ids=report.books.map(book=>book.id);
 assert(ids.length===BOOK_IDS.length&&new Set(ids).size===BOOK_IDS.length&&BOOK_IDS.every(id=>ids.includes(id)),'The fresh report must contain exactly the resolved public handbooks');
 const bindings=[],protectedFiles={};
 for(const book of report.books) {
  assert(book.status==='passed'&&book.protectedInputs==='passed','Book build did not pass: '+book.id);
  const receiptPath=await regularOwnedFile(buildRoot,book.readerResult),receiptBytes=await readFile(receiptPath),receipt=JSON.parse(receiptBytes);
  assert(receipt.status==='passed'&&receipt.book===book.id&&receipt.reader===book.reader,'Fresh reader receipt mismatch: '+book.id);
  for(const field of ['version','date','pages','sha256'])assert(receipt.edition[field]===book.identity[field],'Reader/build edition identity mismatch: '+book.id+' '+field);
  const site=await realpath(receipt.site);assert(site===resolve(receipt.site)&&inside(buildRoot,site),'Reader site escapes its fresh build');
  const readerPath=await regularOwnedFile(site,receipt.reader),markdownPath=await regularOwnedFile(site,receipt.markdown);
  assert(hash(await readFile(readerPath))===receipt.readerSha256&&hash(await readFile(markdownPath))===receipt.markdownSha256,'Changed reader or Markdown bytes: '+book.id);
  const manifestPath=await regularOwnedFile(buildRoot,receipt.candidateManifest),manifestBytes=await readFile(manifestPath),manifest=JSON.parse(manifestBytes);
  const readerRoot=await realpath(receipt.output),edition={...manifest,id:book.id};
  const variants=await resolvePdfVariants(resolve(readerRoot,'work/book'),edition,{path:relative(readerRoot,manifestPath),sha256:hash(manifestBytes)},{candidate:true,collectionRoot:readerRoot,measurePdfPages:true});
  for(const variant of variants) {
   const input=await regularOwnedFile(buildRoot,variant.theme==='light'?book.pdfs.daytime:book.pdfs.lateNight);
   assert(hash(await readFile(input))===variant.sha256,'Browser reader is not bound to the newly built PDF: '+book.id+' '+variant.theme);
   protectedFiles[input]={sha256:variant.sha256,bytes:(await lstat(input)).size};
  }
  protectedFiles[receiptPath]={sha256:hash(receiptBytes),bytes:receiptBytes.length};protectedFiles[manifestPath]={sha256:hash(manifestBytes),bytes:manifestBytes.length};
  await snapshotSite(site,protectedFiles);
  bindings.push({book:book.id,identity:book.identity,site,reader:readerPath,markdown:markdownPath,readerSha256:receipt.readerSha256,markdownSha256:receipt.markdownSha256,readerResult:receiptPath,manifest:manifestPath,variants,syntheticBodyNote:book.bodyNoteCoverage==='both-pdfs-reader-and-markdown-passed'});
 }
 return {bindings,protectedFiles};
}

async function checkSystemChoice(page,url) {
 await page.setViewportSize({width:390,height:900});await page.emulateMedia({media:'screen',colorScheme:'light'});await page.goto(url);
 await page.locator('[data-theme-trigger]:visible').first().click();await page.locator('[data-theme-choice="system"]:visible').click();
 const records=[];
 for(const scheme of ['light','dark','light']) {
  await page.emulateMedia({media:'screen',colorScheme:scheme});
  await page.waitForFunction(scheme=>document.documentElement.dataset.theme===scheme,scheme);
  const info=await page.evaluate(async()=>{
   const images=[...document.querySelectorAll('figure[data-artwork-paired] img')];await Promise.all(images.map(image=>{image.loading='eager';return image.decode();}));
   return {preference:localStorage.getItem('handbook-theme'),resolved:document.documentElement.dataset.theme,labels:[...document.querySelectorAll('[data-theme-label]')].map(label=>label.textContent),checked:[...document.querySelectorAll('[data-theme-choice="system"]')].map(choice=>choice.getAttribute('aria-checked')),sources:images.map(image=>image.currentSrc.includes('/assets/dark/'))};
  });
  assert(info.preference==='system'&&info.resolved===scheme&&info.labels.every(label=>label==='System')&&info.checked.every(value=>value==='true')&&info.sources.every(dark=>dark===(scheme==='dark')),'System preference or live system-change behavior failed');
  records.push({scheme,...info,transitionWithoutReload:true});
 }
 await page.reload();assert(await page.evaluate(()=>localStorage.getItem('handbook-theme'))==='system','System preference did not persist');
 return {status:'passed',records,persistedAcrossReload:true};
}

async function checkBook(createContext,binding,output,transportMode) {
 const result={book:binding.book,status:'running',phase:'bind-transport',transport:transportMode,wireHttpVerified:false,releaseGateStatus:'blocked',identity:binding.identity,readerSha256:binding.readerSha256,markdownSha256:binding.markdownSha256,workerAttempts:1,startedAt:new Date().toISOString()};
 const screenshots=resolve(output,binding.book,'output/playwright');
 await mkdir(screenshots,{recursive:true});
 let transport,context,lease;const assetFailures=[];
 try {
  transport=await createBrowserTransport({site:binding.site,mode:transportMode});
  const {origin}=transport,url=origin+'/'+binding.book+'/';
  result.transportScope=transport.evidenceScope;
  lease=await createContext({viewport:{width:390,height:900},acceptDownloads:true,serviceWorkers:'block'},{purpose:binding.book+'-main'});context=lease.context;
  await transport.initializeContext(context);
  const page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('response',response=>{if(response.url().startsWith(origin)&&response.status()>=400)assetFailures.push({url:response.url(),status:response.status()});});
  result.phase='responsive-reader';
  result.responsive=await checkReaderBrowser(page,{urls:[url],screenshotDirectory:screenshots});
  result.phase='system-choice';result.system=await checkSystemChoice(page,url);
  result.phase='all-runtime-images';await page.goto(url);result.decodedImages=await page.evaluate(async()=>{const images=[...document.images];await Promise.all(images.map(image=>{image.loading='eager';return image.decode();}));if(images.some(image=>image.naturalWidth<1))throw Error('Broken runtime image');return images.length;});
  result.phase='fallbacks';result.fallbacks=await checkReaderFallbacks(page,[url],{initializeContext:transport.initializeContext,createContext:(options,{purpose})=>createContext(options,{purpose:binding.book+'-'+purpose})});
  result.phase='cover-actions';result.cover=[];
  for(const width of [390,640,641,768,1024,1440]) {await page.setViewportSize({width,height:900});await page.emulateMedia({media:'screen'});await page.goto(url);await page.evaluate(()=>document.fonts.ready);result.cover.push(await checkCoverActionLayout(page));}
  result.phase='exact-downloads';result.downloads=[];
  for(const variant of binding.variants) {
   const response=await transport.fetchIdentity({page,context,url:origin+variant.publicUrl});
   assert(response.status===200&&response.mime?.split(';')[0].trim()==='application/pdf'&&response.sha256===variant.sha256&&response.bytes===variant.bytes,'PDF transport route/MIME/hash/size mismatch');
   await page.goto(url);const anchor=page.locator('.cover a[data-pdf-theme="'+variant.theme+'"]');
   assert(await anchor.getAttribute('href')===variant.publicUrl&&await anchor.getAttribute('download')===variant.downloadFilename,'PDF anchor route or filename mismatch');
   const label=await anchor.getAttribute('aria-label');assert(label?.includes('content edition '+binding.identity.version)&&label.includes(variant.pages+' pages'),'Accessible PDF identity mismatch');
   const [download]=await Promise.all([page.waitForEvent('download'),anchor.press('Enter')]);assert(download.suggestedFilename()===variant.downloadFilename,'Wrong browser-saved PDF filename');
   const downloadedBytes=await readFile(await download.path());assert(hash(downloadedBytes)===variant.sha256&&downloadedBytes.length===variant.bytes,'Browser-saved PDF digest/size mismatch');
   const savedPath=resolve(output,binding.book,'downloads',variant.downloadFilename);await mkdir(resolve(output,binding.book,'downloads'),{recursive:true});await writeFile(savedPath,downloadedBytes,{flag:'wx'});
   result.downloads.push({theme:variant.theme,route:variant.publicUrl,sha256:variant.sha256,pages:variant.pages,bytes:variant.bytes,httpStatus:response.status,mime:response.mime,wireHttpVerified:response.wireHttpVerified,savedFilename:download.suggestedFilename(),savedPath,browserSavedHash:'passed'});
  }
  const markdownRoute='/'+binding.book+'/editions/v'+binding.identity.version+'/'+binding.book+'-v'+binding.identity.version+'.md';
  const md=await transport.fetchIdentity({page,context,url:origin+markdownRoute}),markdownBytes=await readFile(binding.markdown);assert(md.status===200&&md.mime?.split(';')[0].trim()==='text/markdown'&&md.sha256===binding.markdownSha256&&md.bytes===markdownBytes.length,'Markdown transport route/MIME/hash/size mismatch');
  await page.goto(url);const mdAnchor=page.locator('.cover a[data-markdown-download]');assert(await mdAnchor.getAttribute('href')===markdownRoute,'Markdown anchor edition route mismatch');const [mdDownload]=await Promise.all([page.waitForEvent('download'),mdAnchor.press('Enter')]);
  const mdSaved=await readFile(await mdDownload.path());assert(mdDownload.suggestedFilename()===binding.book+'-v'+binding.identity.version+'.md'&&hash(mdSaved)===binding.markdownSha256&&mdSaved.length===markdownBytes.length,'Browser-saved Markdown filename/hash/size mismatch');
  const mdSavedPath=resolve(output,binding.book,'downloads',mdDownload.suggestedFilename());await writeFile(mdSavedPath,mdSaved,{flag:'wx'});
  result.markdown={route:markdownRoute,sha256:binding.markdownSha256,bytes:mdSaved.length,httpStatus:md.status,mime:md.mime,wireHttpVerified:md.wireHttpVerified,savedFilename:mdDownload.suggestedFilename(),savedPath:mdSavedPath,browserSavedHash:'passed'};
  if(binding.syntheticBodyNote)assert(markdownBytes.toString('utf8').includes('SYNTHETIC PIPELINE FIXTURE ONLY.')&&(await page.locator('main').innerText()).includes('SYNTHETIC PIPELINE FIXTURE ONLY.'),'Newly authored fixture note did not reach browser/Markdown');
  result.phase='light-browser-print';await page.locator('[data-theme-trigger]:visible').first().click();await page.locator('[data-theme-choice="dark"]:visible').click();await page.emulateMedia({media:'print'});
  assert(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor)==='rgb(255, 255, 255)','Browser print background is not Light');await page.emulateMedia({media:'screen'});result.lightBrowserPrint='passed';
  result.phase='navigation';await page.setViewportSize({width:390,height:900});await page.goto(url);await page.locator('.cover a[href="#contents"]').click();assert(page.url().endsWith('#contents'),'Explore failed');
  await page.locator('[data-open-search]:visible').first().click();assert(await page.locator('#search-dialog').isVisible(),'Search failed');await page.keyboard.press('Escape');
  const toc=page.locator('[data-open-toc]:visible').first();assert(await toc.count(),'Mobile Contents action missing');await toc.click();assert(await page.locator('#toc-dialog').isVisible(),'Contents failed');await page.keyboard.press('Escape');
  await page.locator('a.handbooks-return:visible,a.handbooks-return-mobile:visible').first().click();assert(new URL(page.url()).pathname==='/','Candidate gallery return failed');
  assert(assetFailures.length===0&&transport.failures.length===0,'Candidate assets returned transport failures: '+JSON.stringify([...assetFailures,...transport.failures]));
  Object.assign(result,{status:'passed',phase:'complete',assetFailures,navigation:'passed',wireHttpVerified:transportMode==='tcp',releaseGateStatus:transportMode==='tcp'?'passed':'blocked'});
 }catch(error){Object.assign(result,{status:'failed',error:error.stack,assetFailures});}
 finally {await lease?.close();if(transport){result.transportRequests=transport.requests;result.blockedExternalRequests=transport.blocked;result.transportFailures=transport.failures;await transport.close();}}
 result.finishedAt=new Date().toISOString();await save(resolve(output,binding.book,'browser-result.json'),result);return result;
}

export async function testCandidateBrowsers({playwrightModule,browser:browserPath,bookBuildReport,output,transport='tcp',executionContext,capabilityReceipt,capabilityReceiptSha256}) {
 assert(['tcp','playwright-route'].includes(transport),'Unknown explicit browser transport');
 for(const [name,path]of Object.entries({playwrightModule,browser:browserPath,bookBuildReport,output}))assert(isAbsolute(path??''),name+' must be an explicit absolute path');
 const executionProvenance=await browserExecutionProvenance({executionContext,capabilityReceipt,capabilityReceiptSha256});
 const buildBytes=await readFile(bookBuildReport),build=JSON.parse(buildBytes),root=await realpath(build.root);
 validateOutputLocation(root,output);await mkdir(output);
 const started=toolingFingerprint(root),report={schemaVersion:1,kind:'same-artifact-candidate-browser-fixtures',status:'running',transport,wireHttpVerified:false,releaseGateStatus:'blocked',fixtureOnly:true,publicationApproved:false,collectionReviewStarted:false,executionProvenance,root,output,bookBuildReport,bookBuildReportSha256:hash(buildBytes),inputBuildFinishedAt:build.finishedAt,inputArtifactsBuiltByThisInvocation:false,toolingStartSha256:started,startedAt:new Date().toISOString(),books:[]};
 if(build.kind==='fresh-collection-candidate-build')Object.assign(report,{kind:'same-artifact-editorial-candidate-browser-proof',fixtureOnly:false,collectionReviewStarted:true,cycleId:build.cycleId,ledgerSha256:build.ledgerSha256});
 report.browserComponentInputs=await componentInputs();
 await writeFile(resolve(output,'claim.json'),JSON.stringify({phase:'candidate-browser-fixtures',status:'running',workerAttempts:1,startedAt:report.startedAt,toolingStartSha256:started},null,2)+'\n',{flag:'wx'});
 await save(resolve(output,'browser-results.json'),report);
 const leases=new Set();
 try {
  const bound=await bindBooks(build);await save(resolve(output,'protected-browser-inputs-before.json'),bound.protectedFiles);
  report.runtime={playwrightModule:await realpath(playwrightModule),playwrightModuleSha256:hash(await readFile(playwrightModule)),browser:await realpath(browserPath),browserSha256:hash(await readFile(browserPath))};
  report.runtime.launchProfile='single-process-per-context';report.runtime.args=MANAGED_BROWSER_ARGS;report.runtime.contextProcesses=[];
  const {chromium}=await import(pathToFileURL(playwrightModule).href);
  const createContext=async(options,{purpose})=>{
   const record={purpose,startedAt:new Date().toISOString(),headless:true,callerDeclaredExecutionContext:executionProvenance.callerDeclaredContext,executionContextSource:executionProvenance.declarationSource,hostSandboxVerifiedByWorker:false,approvalVerifiedByWorker:false};report.runtime.contextProcesses.push(record);
   let browser,context,closed=false;
   const lease={get context(){return context;},async close(){if(closed)return;closed=true;try{await context?.close();}finally{await browser?.close();record.closedAt=new Date().toISOString();leases.delete(lease);}}};leases.add(lease);
   try {
    browser=await chromium.launch({headless:true,executablePath:browserPath,args:MANAGED_BROWSER_ARGS});record.chromiumVersion=browser.version();
    report.runtime.chromiumVersion??=browser.version();assert(record.chromiumVersion===report.runtime.chromiumVersion,'Browser version changed during proof');
    context=await browser.newContext(options);return lease;
   }catch(error){record.error=error.stack;await lease.close();throw error;}
  };
  for(const binding of bound.bindings){report.books.push(await checkBook(createContext,binding,output,transport));await save(resolve(output,'browser-results.json'),report);}
  const changed=[];for(const [file,identity]of Object.entries(bound.protectedFiles))if(hash(await readFile(file))!==identity.sha256||(await lstat(file)).size!==identity.bytes)changed.push(file);
  report.protectedInputs={status:changed.length?'failed':'passed',files:Object.keys(bound.protectedFiles).length,changed};
  await save(resolve(output,'protected-browser-inputs-after.json'),{status:report.protectedInputs.status,files:Object.keys(bound.protectedFiles).length,changed});
  report.bookBuildReportUnchanged=hash(await readFile(bookBuildReport))===report.bookBuildReportSha256;
  report.toolingEndSha256=toolingFingerprint(root);report.toolingUnchanged=report.toolingEndSha256===started;
  report.browserComponentUnchanged=JSON.stringify(await componentInputs())===JSON.stringify(report.browserComponentInputs);
  report.componentStatus=report.books.length===BOOK_IDS.length&&report.books.every(book=>book.status==='passed')&&report.protectedInputs.status==='passed'&&report.bookBuildReportUnchanged&&report.browserComponentUnchanged?'passed':'failed';
  report.wireHttpVerified=transport==='tcp'&&report.componentStatus==='passed';
  report.releaseGateStatus=report.wireHttpVerified&&report.toolingUnchanged?'passed':'blocked';
  report.status=report.componentStatus==='passed'?(transport==='playwright-route'?'diagnostic-passed':report.toolingUnchanged?'passed':'failed'):'failed';
 }catch(error){Object.assign(report,{status:'failed',error:error.stack,toolingEndSha256:toolingFingerprint(root)});}
 finally{for(const lease of [...leases])await lease.close();}
 report.finishedAt=new Date().toISOString();report.limitations=['Browser fixture proof is bound to the exact input build report artifacts; this invocation does not rebuild them. It is not live research, human appearance approval, a synchronized weekly review, or publication approval.',executionProvenance.scope,...(executionProvenance.capabilityReceipt?[executionProvenance.capabilityReceipt.scope]:[]),...(transport==='playwright-route'?['All HTTP-shaped responses were fulfilled by Playwright from pinned local fixture files. No TCP listener, wire HTTP, deployed server, TLS configuration, hosting headers or production routing was verified. Routed diagnostics cannot satisfy the full-pipeline wire-HTTP gate.']:[])];
 await save(resolve(output,'browser-results.json'),report);await save(resolve(output,'claim.json'),{phase:'candidate-browser-fixtures',status:report.status,workerAttempts:1,startedAt:report.startedAt,finishedAt:report.finishedAt,toolingStartSha256:started,toolingEndSha256:report.toolingEndSha256});return report;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const args=process.argv.slice(2),options={};
 const keys={'--playwright-module':'playwrightModule','--browser':'browser','--book-build-report':'bookBuildReport','--output':'output','--transport':'transport','--execution-context':'executionContext','--capability-receipt':'capabilityReceipt','--capability-receipt-sha256':'capabilityReceiptSha256'};
 for(let index=0;index<args.length;index++){assert(keys[args[index]]&&args[index+1]&&!args[index+1].startsWith('--'),'Usage: test-candidate-browsers.mjs --playwright-module /absolute/index.mjs --browser /absolute/chromium --book-build-report /absolute/book-build-pipeline.json --output /absolute/fresh-directory');assert(!options[keys[args[index]]],'Duplicate option');options[keys[args[index]]]=args[++index];}
 const report=await testCandidateBrowsers(options);console.log(JSON.stringify(report,null,2));if(!['passed','diagnostic-passed'].includes(report.status))process.exitCode=1;
}

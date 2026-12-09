#!/usr/bin/env node
/** Freeze minimal approved build inputs for the fixed Linux handbook profile. */
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {resolveApprovedEditions,stageCandidate,verifyStaging,toolingFingerprint,sha256} from './lib/collection-runtime.mjs';
import {loadReviewScope} from './lib/public-review-scope.mjs';
import {approvedChangelogEvidence} from './lib/approved-changelog-evidence.mjs';
import {packArtwork} from './lib/fixture-artwork.mjs';
const root=path.resolve(import.meta.dirname,'..'),args=process.argv.slice(2),arg=n=>args.includes(n)?args[args.indexOf(n)+1]:undefined,run=path.resolve(arg('--run')),output=path.join(run,arg('--name')??'vm-input');
if(fs.existsSync(output))throw Error('Fresh managed input required');fs.mkdirSync(output);
const scope=loadReviewScope(root);if(!scope)throw Error('Frozen live public scope required for managed assembly');
const editions=resolveApprovedEditions(root),catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json')));
catalog.books=editions.map(e=>({...e.catalogEntry,directory:e.id}));catalog.approvedPublicEditions=Object.fromEntries(editions.map(e=>[e.id,e.version]));fs.writeFileSync(path.join(output,'catalog.json'),JSON.stringify(catalog,null,2)+'\n');
const filter=p=>!p.split(path.sep).some(v=>['node_modules','__pycache__','.DS_Store','.git','validation','logs'].includes(v));
for(const relative of ['automation','publish-evidence-backed-handbook/scripts','publish-evidence-backed-handbook/assets','publish-evidence-backed-handbook/references','site/site'])fs.cpSync(path.join(root,relative),path.join(output,relative),{recursive:true,dereference:true,filter});
for(const relative of ['publish-evidence-backed-handbook/SKILL.md','publish-evidence-backed-handbook/README.md','publish-evidence-backed-handbook/requirements.txt','publish-evidence-backed-handbook/handbook-spec.json'])fs.copyFileSync(path.join(root,relative),path.join(output,relative));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'publish-evidence-backed-handbook/references/specimen/manifest.json')));
for(const name of Object.keys(manifest.inputs)){const dest=path.join(output,'publish-evidence-backed-handbook',name);if(!fs.existsSync(dest)){fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,'publish-evidence-backed-handbook',name),dest);}}
const stages=[];
for(const edition of editions){
 const staged=stageCandidate({root,edition,output:path.join(run,'fixture-input-staging-'+(arg('--name')??'vm-input'),edition.id)});verifyStaging(staged);stages.push(staged);
 fs.renameSync(staged.book,path.join(output,edition.id));const book=path.join(output,edition.id);
 // Preserve original config bytes and every explicit approved comparison input.
 fs.copyFileSync(edition.configPath,path.join(book,'pdf-config.json'));
 if(edition.configuredComparisonBaseline!==edition.pdf){const p=path.join(book,path.relative(edition.bookRoot,edition.configuredComparisonBaseline));fs.mkdirSync(path.dirname(p),{recursive:true});fs.copyFileSync(edition.configuredComparisonBaseline,p);}
 const manifest=JSON.parse(fs.readFileSync(edition.manifestPath)),adapter=JSON.parse(fs.readFileSync(path.join(root,'automation/book-review-adapters.json'))).books[edition.id];
 const changelogProof=edition.id==='production-ai-engineering'?null:approvedChangelogEvidence(edition.bookRoot,manifest);
 for(const rel of [manifest.candidate_validation,manifest.changelog?.decision,adapter?.historicalValidation,changelogProof?.decision.relative,changelogProof?.validation.relative]){
  if(!rel||!fs.existsSync(path.join(edition.bookRoot,rel)))continue;const dest=path.join(book,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});if(!fs.existsSync(dest))fs.copyFileSync(path.join(edition.bookRoot,rel),dest);
 }
 if(edition.id==='production-ai-engineering')for(const rel of ['automation','scripts'])fs.cpSync(path.join(edition.bookRoot,rel),path.join(book,rel),{recursive:true,filter});
 if(edition.id==='production-ai-engineering')for(const name of ['prepare-weekly-handbook-review.sh','run-weekly-handbook-review.sh','resolve-production-baseline.mjs'])fs.copyFileSync(path.join(root,'production-ai-engineering/automation',name),path.join(book,'automation',name));
}
for(const name of ['package.json','package-lock.json'])fs.copyFileSync(path.join(root,'automation/validation/managed-package-lock',name),path.join(output,name));
const host=toolingFingerprint(root),priorScope=process.env.HANDBOOK_PUBLIC_SCOPE,priorHash=process.env.HANDBOOK_PUBLIC_SCOPE_SHA256;delete process.env.HANDBOOK_PUBLIC_SCOPE;delete process.env.HANDBOOK_PUBLIC_SCOPE_SHA256;
const copied=toolingFingerprint(output);process.env.HANDBOOK_PUBLIC_SCOPE=priorScope;process.env.HANDBOOK_PUBLIC_SCOPE_SHA256=priorHash;
if(host!==copied)throw Error('Frozen managed input has a different logical tooling/input fingerprint: '+host+' vs '+copied);
const scopeDir=path.join(output,'public/review-scope');fs.mkdirSync(scopeDir,{recursive:true});
const paths={};
for(const original of new Set([process.env.HANDBOOK_PUBLIC_SCOPE,scope.authoritySettings.path,...scope.evidence.map(e=>e.path),...scope.books.map(b=>b.catalogPath)])){
 const identicalPdf=scope.books.find(b=>original.endsWith('.pdf')&&b.livePdfSha256===sha256(original));
 if(identicalPdf){
  const relative=path.join(identicalPdf.entry.id,identicalPdf.entry.pdf);
  if(sha256(path.join(output,relative))!==sha256(original))throw Error('Transported live PDF identity differs');
  paths[original]=relative;continue;
 }
 const relative='public/review-scope/'+Object.keys(paths).length+'-'+path.basename(original);
 fs.copyFileSync(original,path.join(output,relative));paths[original]=relative;
}
const publicScope={receipt:paths[process.env.HANDBOOK_PUBLIC_SCOPE],sha256:process.env.HANDBOOK_PUBLIC_SCOPE_SHA256,paths};
const artworkCopies = packArtwork(output, editions, path.join(run, 'fixture-input-staging-' + path.basename(output)));
const files={};let total=0;const walk=d=>{for(const name of fs.readdirSync(d).sort()){const p=path.join(d,name),stat=fs.lstatSync(p);if(stat.isSymbolicLink())throw Error('No links in managed source');if(stat.isDirectory())walk(p);else{files[path.relative(output,p)]={bytes:stat.size,sha256:sha256(p)};total+=stat.size;}}};walk(output);
if(total>650*1024*1024)throw Error('Managed source exceeds reviewed 650 MiB bound');
const contract={kind:'bounded-handbook-managed-inputs',publicationApproved:false,fixtureOnly:true,sourceRoot:output,originalRoot:root,toolingSha256:host,publicScope,artworkCopies,books:editions.map(e=>({id:e.id,version:e.version,pdfSha256:e.sha256})),files,bytes:total};fs.writeFileSync(path.join(output,'managed-inputs.json'),JSON.stringify(contract,null,2)+'\n');
fs.writeFileSync(path.join(run,'managed-inputs-receipt.json'),JSON.stringify({status:'passed',output,toolingSha256:host,bytes:total,files:Object.keys(files).length,contractSha256:sha256(path.join(output,'managed-inputs.json')),publicationApproved:false},null,2)+'\n');console.log(JSON.stringify({status:'passed',output,bytes:total,files:Object.keys(files).length,toolingSha256:host},null,2));

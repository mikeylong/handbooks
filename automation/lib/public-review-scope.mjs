/** Review-only scope. Never changes catalog, approvals, or public output. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const assert=(ok,message)=>{if(!ok)throw Error(message);};
export function publishedEntries(catalog){
 const entries=catalog.books.filter(b=>b.status==='published'&&b.visibility!=='private');
 assert(entries.length>0,'No published editions');
 assert(new Set(entries.map(b=>b.id)).size===entries.length,'Duplicate public book');
 assert(entries.every(b=>catalog.approvedPublicEditions?.[b.id]===b.version),'Published/approved edition mismatch');
 assert(Object.keys(catalog.approvedPublicEditions??{}).length===entries.length,'Approval set and published set differ');
 return entries;
}
export function loadReviewScope(root){
 const file=process.env.HANDBOOK_PUBLIC_SCOPE;
 if(!file)return null;
 assert(path.isAbsolute(file)&&hash(file)===process.env.HANDBOOK_PUBLIC_SCOPE_SHA256,'Explicit frozen public scope hash required');
 let scope=read(file);
 if(fs.realpathSync(root)!==scope.collectionRoot){
  // Managed transport retains the original live receipt bytes and every item
  // of its authority evidence. Only paths relocate; approval and hashes do not.
  const contractFile=path.join(root,'managed-inputs.json');
  if(!fs.existsSync(contractFile))return null; // disposable negative fixtures
  const contract=read(contractFile),transport=contract.publicScope;
  if(!transport)return null;
  assert(contract.kind==='bounded-handbook-managed-inputs'&&contract.publicationApproved===false,'Invalid managed scope contract');
  assert(transport.sha256===hash(file)&&path.resolve(root,transport.receipt)===file,'Managed scope receipt identity drift');
  const relocated=original=>{
   const relative=transport.paths[original],target=relative&&path.resolve(root,relative);
   assert(target&&target.startsWith(fs.realpathSync(root)+'/')&&fs.realpathSync(target)===target,'Invalid managed scope evidence path');
   assert(contract.files[relative]?.sha256===hash(target),'Managed scope transport evidence drift');
   return target;
  };
  assert(JSON.stringify(scope.liveIds.slice().sort())===JSON.stringify(contract.books.map(b=>b.id).sort()),'Managed scope title set drift');
  scope={...scope,collectionRoot:fs.realpathSync(root),authoritySettings:{...scope.authoritySettings,path:relocated(scope.authoritySettings.path)},evidence:scope.evidence.map(e=>({...e,path:relocated(e.path)})),books:scope.books.map(b=>({...b,catalogPath:relocated(b.catalogPath),authorityRoot:fs.realpathSync(root),bookRoot:path.join(fs.realpathSync(root),b.entry.id)}))};
 }
 assert(scope.status==='passed'&&scope.kind==='live-public-review-scope'&&scope.publicationApproved===false,'Invalid public review scope receipt');
 assert(hash(scope.authoritySettings.path)===scope.authoritySettings.sha256,'Review authority settings drift');
 assert(Array.isArray(scope.books)&&scope.books.length>0,'Empty public review scope');
 const ids=scope.books.map(b=>b.entry.id).sort();
 assert(new Set(ids).size===ids.length&&JSON.stringify(ids)===JSON.stringify([...scope.liveIds].sort()),'Live and approved review sets differ');
 for(const evidence of scope.evidence)assert(hash(evidence.path)===evidence.sha256,'Scope evidence drift: '+evidence.path);
 for(const book of scope.books){
  assert(hash(book.catalogPath)===book.catalogSha256,'Scope catalog drift');
  const entries=publishedEntries(read(book.catalogPath));
  assert(entries.some(entry=>JSON.stringify(entry)===JSON.stringify(book.entry)),'Scope entry not approved by its catalog');
  assert(hash(path.join(book.bookRoot,'release-manifest.json'))===book.manifestSha256,'Scope manifest drift');
  assert(book.livePdfSha256===book.entry.pdfSha256,'Live PDF differs from approved metadata');
 }
 return scope;
}
export function reviewScopeBooks(root){
 const scope=loadReviewScope(root);
 return scope?scope.books:publishedEntries(read(path.join(root,'catalog.json'))).map(entry=>({entry,catalogPath:path.join(root,'catalog.json'),bookRoot:fs.realpathSync(path.join(root,entry.directory))}));
}

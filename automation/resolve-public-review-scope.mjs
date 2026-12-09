#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {publishedEntries} from './lib/public-review-scope.mjs';
const args=process.argv.slice(2),arg=name=>{const i=args.indexOf(name);if(i<0)throw Error('Missing '+name);return args[i+1];};
const root=fs.realpathSync(path.resolve(arg('--root'))),output=path.resolve(arg('--output'));
const allowed=[path.join(root,'weekly-reviews')+'/',path.join(root,'automation/validation')+'/'];
if(!allowed.some(p=>output.startsWith(p))||fs.existsSync(output))throw Error('Fresh isolated review-scope output required');
let ancestor=path.dirname(output);while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
if(fs.realpathSync(ancestor)!==ancestor)throw Error('Symlink redirected output refused');
fs.mkdirSync(output,{recursive:true});
const hash=buffer=>crypto.createHash('sha256').update(buffer).digest('hex'),read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const settingsFile=path.join(root,'automation/public-review-authority.json'),settings=read(settingsFile),evidence=[];
const fetch=(route,name)=>{
 const url=new URL(route,settings.publicHost);if(url.origin!==settings.publicHost)throw Error('Foreign public route refused');
 const bytes=execFileSync('curl',['--fail','--silent','--show-error','--location','--max-time','90',url.href],{maxBuffer:64*1024*1024});
 const file=path.join(output,name);fs.writeFileSync(file,bytes,{flag:'wx'});evidence.push({url:url.href,path:file,sha256:hash(bytes),bytes:bytes.length,accessedAt:new Date().toISOString()});return bytes;
};
try{
 const gallery=fetch('/','gallery.html').toString(),sitemap=fetch('/sitemap.xml','sitemap.xml').toString();
 const liveIds=[...gallery.matchAll(/class="handbook-card-link"[^>]*href="\/([a-z0-9-]+)\/"/g)].map(m=>m[1]);
 if(!liveIds.length||new Set(liveIds).size!==liveIds.length)throw Error('Missing or duplicate live gallery books');
 const sitemapIds=[...sitemap.matchAll(/<loc>https:\/\/handbooks\.surfaces\.systems\/([a-z0-9-]+)\/<\/loc>/g)].map(m=>m[1]);
 if(JSON.stringify([...sitemapIds].sort())!==JSON.stringify([...liveIds].sort()))throw Error('Gallery/sitemap current reader sets differ');
 const roots=[root,...settings.additionalCatalogRoots],catalogs=roots.map(dir=>({dir,file:path.join(dir,'catalog.json'),catalog:read(path.join(dir,'catalog.json'))}));
 const approvedIds=[...new Set(catalogs.flatMap(c=>publishedEntries(c.catalog).map(b=>b.id)))];
 const absent=approvedIds.filter(id=>!liveIds.includes(id));
 if(absent.length)throw Error('Approved public metadata lists titles absent from live discovery; resolve retirement or discovery drift: '+absent.join(', '));
 const books=[];
 for(const id of liveIds){
  const reader=fetch('/'+id+'/',id+'-reader.html').toString();
  const versions=[...reader.matchAll(new RegExp('/'+id+'/editions/v(\\d+\\.\\d+\\.\\d+)/','g'))].map(m=>m[1]);
  const version=versions[0];if(!version)throw Error(id+': current edition absent from live reader');
  let selected;
  for(const catalog of catalogs){const entry=publishedEntries(catalog.catalog).find(b=>b.id===id&&b.version===version);if(entry){selected={...catalog,entry};break;}}
  if(!selected)throw Error(id+': live edition has no approved local metadata');
  const {entry,file,dir}=selected,bookRoot=fs.realpathSync(path.join(dir,entry.directory));
  if(!bookRoot.startsWith(fs.realpathSync(dir)+'/'))throw Error('Approved book escapes catalog root');
  const manifestFile=path.join(bookRoot,'release-manifest.json'),manifest=read(manifestFile);
  for(const [field,value]of Object.entries({version:entry.version,sha256:entry.pdfSha256,pdf:entry.pdf,pages:entry.pages,title:entry.title}))if(manifest[field]!==value)throw Error(id+': release/catalog mismatch '+field);
  const edition=fetch('/'+id+'/editions/v'+version+'/',id+'-edition.html').toString();
  const pdfRoute='/'+id+'/editions/v'+version+'/'+path.basename(entry.pdf);
  if(!reader.includes(pdfRoute)||!edition.includes(pdfRoute))throw Error(id+': current PDF route absent');
  const pdf=fetch(pdfRoute,id+'-daytime.pdf');
  if(hash(pdf)!==entry.pdfSha256||hash(fs.readFileSync(path.join(bookRoot,entry.pdf)))!==entry.pdfSha256)throw Error(id+': live/approved PDF hash mismatch');
  books.push({entry,bookRoot,catalogPath:file,catalogSha256:hash(fs.readFileSync(file)),manifestSha256:hash(fs.readFileSync(manifestFile)),livePdfSha256:hash(pdf),pdfRoute});
 }
 const workspaceIds=publishedEntries(catalogs[0].catalog).map(b=>b.id);
 const receipt={schemaVersion:1,kind:'live-public-review-scope',status:'passed',collectionRoot:root,checkedAt:new Date().toISOString(),liveIds,books,evidence,authoritySettings:{path:settingsFile,sha256:hash(fs.readFileSync(settingsFile))},workspaceCatalogOmissions:liveIds.filter(id=>!workspaceIds.includes(id)),excludedWorkspaceEntries:catalogs[0].catalog.books.filter(b=>!liveIds.includes(b.id)).map(b=>({id:b.id,status:b.status})),publicationApproved:false};
 const file=path.join(output,'public-scope.json');fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({status:'passed',books:liveIds,receipt:file,sha256:hash(fs.readFileSync(file)),workspaceCatalogOmissions:receipt.workspaceCatalogOmissions},null,2));
}catch(error){fs.writeFileSync(path.join(output,'failed.json'),JSON.stringify({status:'failed',error:error.stack,evidence,publicationApproved:false},null,2));throw error;}

#!/usr/bin/env node
/** Resolve the exact approved comparison PDF without changing publication state. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export function resolveProductionBaseline(workspace,{scope=process.env.HANDBOOK_PUBLIC_SCOPE,scopeSha256=process.env.HANDBOOK_PUBLIC_SCOPE_SHA256}={}){
 const root=fs.realpathSync(workspace),manifestPath=path.join(root,'release-manifest.json');
 if(fs.lstatSync(manifestPath).isSymbolicLink())throw Error('Approved manifest must be a regular file');
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 if(manifest.id!=='production-ai-engineering'||manifest.approvalStatus!=='approved'||manifest.publicationApproved!==true)throw Error('Approved Production release manifest required');
 if(typeof manifest.pdf!=='string'||path.isAbsolute(manifest.pdf)||manifest.pdf.split(/[\\/]/).includes('..'))throw Error('Unsafe approved Production PDF path');
 const pdf=path.resolve(root,manifest.pdf);
 if(!pdf.startsWith(root+path.sep)||fs.lstatSync(pdf).isSymbolicLink()||fs.realpathSync(pdf)!==pdf||!fs.statSync(pdf).isFile())throw Error('Approved Production PDF must be an owned regular file');
 if(digest(pdf)!==manifest.sha256)throw Error('Approved Production PDF hash mismatch');
 if(scope||scopeSha256){
  if(!scope||!scopeSha256||digest(scope)!==scopeSha256)throw Error('Frozen public scope identity mismatch');
  const receipt=JSON.parse(fs.readFileSync(scope,'utf8')),matches=receipt.books.filter(b=>b.entry.id==='production-ai-engineering');
  if(receipt.status!=='passed'||matches.length!==1)throw Error('Verified Production public scope required');
  const expected=matches[0];
  if(expected.manifestSha256!==digest(manifestPath)||expected.entry.version!==manifest.version||expected.livePdfSha256!==manifest.sha256||expected.entry.pdf!==manifest.pdf)throw Error('Production baseline differs from current frozen public edition');
 }
 return pdf;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{if(process.argv.length!==3)throw Error('Usage: resolve-production-baseline.mjs /absolute/book');console.log(resolveProductionBaseline(process.argv[2]));}
 catch(error){console.error(error.message);process.exitCode=1;}
}

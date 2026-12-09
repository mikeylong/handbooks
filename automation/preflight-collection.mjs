#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadReviewScope} from './lib/public-review-scope.mjs';
import {preflightCollection, stageCandidate, verifyStaging, toolingFingerprint, requireFixtureReceipt, validateOutputLocation} from './lib/collection-runtime.mjs';
const args=process.argv.slice(2);
const value=name=>{const i=args.indexOf(name);if(i<0)throw new Error(`Required ${name}`);return args[i+1];};
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=validateOutputLocation(root,value('--output'));
fs.mkdirSync(output,{recursive:true});
let receipt;
try {
  if(!loadReviewScope(root))throw Error('Live public scope receipt required; resolve the current public collection first');
  requireFixtureReceipt(root,JSON.parse(fs.readFileSync(value('--fixture-receipt'),'utf8')));
  receipt=preflightCollection({root,python:value('--python')});
  receipt.staging=receipt.editions.map(edition=>{const staged=stageCandidate({root,edition,output:path.join(output,edition.id)});verifyStaging(staged);return staged;});
  receipt.toolingSha256=toolingFingerprint(root);
}catch(error){receipt={schemaVersion:1,status:'failed',error:error.message,publicationApproved:false};process.exitCode=1;}
fs.writeFileSync(path.join(output,'preflight.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({status:receipt.status,receipt:path.join(output,'preflight.json'),error:receipt.error,publicationApproved:false},null,2));

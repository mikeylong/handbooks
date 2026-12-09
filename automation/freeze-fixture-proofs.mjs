#!/usr/bin/env node
/** Freeze exact, retained fixture reports. Does not run any review worker. */
import fs from 'node:fs';
import path from 'node:path';
import {sha256,toolingFingerprint,validateOutputLocation,validateFixtureProofs} from './lib/collection-runtime.mjs';
const root=path.resolve(import.meta.dirname,'..'),args=process.argv.slice(2);
const arg=name=>{const i=args.indexOf(name);if(i<0||!args[i+1])throw Error('Missing '+name);return path.resolve(args[i+1]);};
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const output=validateOutputLocation(root,arg('--output')),inputs=read(arg('--inputs')),fingerprint=toolingFingerprint(root);
fs.mkdirSync(output);
const save=(name,value)=>{const file=path.join(output,name);fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});return file;};
const bind=file=>{if(!path.isAbsolute(file))throw Error('Explicit absolute proof path required');return {path:file,sha256:sha256(file)};};
const sources=(inputs.crossRenderer??[]).map(bind);
if(sources.length<2)throw Error('Both generic and exact all-public cross-renderer reports required');
const cross={schemaVersion:1,kind:'composite-cross-renderer-fixture-proof',status:'passed',fixtureOnly:true,publicationApproved:false,sources,artifacts:[]};
for(const source of sources){const report=read(source.path);if(report.status!=='passed')throw Error('Cross-renderer input did not pass');cross.artifacts.push(...report.artifacts);}
const proofs={};
for(const key of ['productionPdf','sharedPdf','bookBuild','readers','browser','protectedInputs','package'])proofs[key]=bind(inputs[key]);
proofs.crossRenderer=bind(save('cross-renderer.json',cross));
const files=new Map(),walk=directory=>{for(const name of fs.readdirSync(directory).sort()){const file=path.join(directory,name),stat=fs.lstatSync(file);if(stat.isSymbolicLink())throw Error('Fixture inventory refuses redirected files');if(stat.isDirectory())walk(file);else if(stat.isFile())files.set(file,bind(file));else throw Error('Unsupported fixture artifact');}};
walk(read(proofs.bookBuild.path).output);walk(read(proofs.browser.path).output);
for(const artifact of cross.artifacts)for(const renderer of artifact.renderers)walk(renderer.directory);
const inventory={schemaVersion:1,kind:'retained-fixture-artifact-inventory',status:'passed',bookBuildReportSha256:proofs.bookBuild.sha256,files:[...files.values()].sort((a,b)=>a.path.localeCompare(b.path))};
proofs.artifactInventory=bind(save('artifact-inventory.json',inventory));
validateFixtureProofs(proofs,{root,toolingSha256:fingerprint});
if(toolingFingerprint(root)!==fingerprint)throw Error('Tooling/input drift while freezing proofs');
const bundle={schemaVersion:1,status:'passed',kind:'frozen-collection-fixture-proofs',createdAt:new Date().toISOString(),toolingSha256:fingerprint,proofs,publicationApproved:false,collectionReviewStarted:false};
const file=save('fixture-proofs.json',bundle);console.log(JSON.stringify({status:'passed',bundle:file,toolingSha256:fingerprint},null,2));

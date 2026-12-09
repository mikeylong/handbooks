import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {PRODUCTION_RESEARCH_ARTIFACTS,parseProductionPreparationPaths,validateProductionResearchHandoff,sha256} from './lib/evidence-contracts.mjs';

const parent=process.argv[2];assert(path.isAbsolute(parent??''),'Explicit fixture parent required');
const output=fs.mkdtempSync(path.join(parent,'import-handoff.')),results=[];
let actualImporterInvocations=0;
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const printed=run=>`weekly_handbook_run_dir=${run}\nweekly_handbook_candidate_edits=${run}/candidate-edits\nweekly_handbook_research_output=${run}/research-output\nweekly_handbook_status=0\n`;
const fixture=name=>{const run=path.join(output,name);fs.mkdirSync(path.join(run,'research-output'),{recursive:true});return run;};
const present=file=>{try{return fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
function fill(directory){for(const name of PRODUCTION_RESEARCH_ARTIFACTS)fs.writeFileSync(path.join(directory,name),name.endsWith('.json')?'[]\n':'Synthetic import contract fixture only.\n',{flag:'wx'});}
const check=(name,fn)=>{try{fn();results.push({name,status:'passed'});}catch(error){results.push({name,status:'failed',error:error.stack});}};
const helperFile=new URL('../production-ai-engineering/automation/run-weekly-handbook-review.sh',import.meta.url),helperSource=fs.readFileSync(helperFile,'utf8');
const importer=helperSource.match(/^import_research_artifacts\(\) \{[\s\S]*?^\}/m)?.[0];assert(importer,'Actual helper importer not found');
const sourceHashes=run=>Object.fromEntries(PRODUCTION_RESEARCH_ARTIFACTS.map(name=>[name,sha256(fs.readFileSync(path.join(run,'research-output',name)))]));
function runImporter(run,{env={}}={}){
 const before=sourceHashes(run);
 actualImporterInvocations++;
 const child=spawnSync('/bin/zsh',['-c',importer+'\nRUN_DIR="$1"\nRESEARCH_OUTPUT_DIR="$2"\nNODE_BIN="$3"\nimport_research_artifacts','fixture',run,path.join(run,'research-output'),process.execPath],{encoding:'utf8',env:{...process.env,...env}});
 fs.writeFileSync(path.join(run,'actual-helper-import.log'),child.stdout+child.stderr,{flag:'wx'});
 assert.deepEqual(sourceHashes(run),before,'Importer changed frozen research inputs');
 return child;
}
function collision(run,name,mode){
 const destination=path.join(run,name),sentinel=path.join(run,'protected-sentinel.txt'),content=Buffer.from('Protected fixture sentinel; must remain byte-identical.\n');
 fs.writeFileSync(sentinel,content,{flag:'wx'});
 if(mode==='file')fs.writeFileSync(destination,content,{flag:'wx'});
 else if(mode==='directory'){fs.mkdirSync(destination);fs.writeFileSync(path.join(destination,'sentinel.txt'),content,{flag:'wx'});}
 else if(mode==='symlink')fs.symlinkSync(sentinel,destination);
 else if(mode==='dangling-symlink')fs.symlinkSync(path.join(run,'uncreated-protected-target.txt'),destination);
 else throw Error('Unknown collision mode');
 const original=present(destination),target=original.isSymbolicLink()?fs.readlinkSync(destination):null;
 return ()=>{
  assert.equal(sha256(fs.readFileSync(sentinel)),sha256(content),'Protected sentinel changed');
  const current=present(destination);assert(current,'Colliding destination disappeared');
  assert.equal(current.ino,original.ino,'Colliding destination was replaced');
  if(mode==='file')assert.equal(sha256(fs.readFileSync(destination)),sha256(content));
  if(mode==='directory')assert.equal(sha256(fs.readFileSync(path.join(destination,'sentinel.txt'))),sha256(content));
  if(target!==null)assert.equal(fs.readlinkSync(destination),target);
  assert.equal(present(path.join(run,'uncreated-protected-target.txt')),null);
 };
}
function noImportedOutputs(run,except){for(const name of PRODUCTION_RESEARCH_ARTIFACTS)if(name!==except)assert.equal(present(path.join(run,name)),null,'Importer created an output before rejecting all inputs/destinations: '+name);}

check('successful exact printed handoff imports through actual helper function',()=>{
 const run=fixture('positive');fill(path.join(run,'research-output'));
 const paths=parseProductionPreparationPaths(printed(run)),receipt=validateProductionResearchHandoff(paths);assert.equal(receipt.artifacts.length,8);assert.equal(receipt.finalizationConsumed,false);
 const child=runImporter(run);assert.equal(child.status,0,child.stderr);
 for(const file of receipt.artifacts)assert.equal(sha256(fs.readFileSync(path.join(run,file.name))),file.sha256);
 assert.throws(()=>validateProductionResearchHandoff(paths),/destination already exists/);
 save(path.join(run,'handoff-receipt.json'),receipt);
});
check('run-root-only reports fail before finalization or importer execution',()=>{const run=fixture('wrong-root');fill(run);assert.throws(()=>validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run))),/ENOENT/);assert.throws(()=>validateProductionResearchHandoff({runDirectory:run,researchOutputDirectory:run}),/exact printed/);});
check('empty, invalid JSON, file link and directory link sources are rejected and preserved',()=>{
 for(const mode of ['empty','json','file-link','directory-link']){const run=fixture('source-'+mode),directory=path.join(run,'research-output');fill(directory);const file=path.join(directory,mode==='json'?'sources.json':'sources.md');if(mode==='empty')fs.writeFileSync(file,'');if(mode==='json')fs.writeFileSync(file,'not json');if(mode==='file-link'){fs.renameSync(file,file+'.preserved');fs.symlinkSync(file+'.preserved',file);}if(mode==='directory-link'){fs.renameSync(directory,directory+'.preserved');fs.symlinkSync(directory+'.preserved',directory,'dir');}assert.throws(()=>validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run))));const child=runImporter(run);assert.notEqual(child.status,0);noImportedOutputs(run);}
});
for(const [index,name]of PRODUCTION_RESEARCH_ARTIFACTS.entries())for(const mode of ['file','directory','symlink','dangling-symlink'])check(`precheck preserves ${mode} destination ${name}`,()=>{
 const run=fixture(`precheck-${index}-${mode}`);fill(path.join(run,'research-output'));const preserved=collision(run,name,mode);
 assert.throws(()=>validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run))),/destination already exists/);preserved();noImportedOutputs(run,name);
});
for(const mode of ['file','directory','symlink','dangling-symlink'])check(`actual importer rejects late last-artifact ${mode} before earlier outputs`,()=>{
 const run=fixture('late-'+mode);fill(path.join(run,'research-output'));validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run)));
 const name=PRODUCTION_RESEARCH_ARTIFACTS.at(-1),preserved=collision(run,name,mode),child=runImporter(run);
 assert.notEqual(child.status,0);assert.match(child.stderr,/destination already exists/);preserved();noImportedOutputs(run,name);
});
for(const mode of ['empty','json','symlink'])check(`actual importer validates every source before creating outputs: late ${mode}`,()=>{
 const run=fixture('late-source-'+mode);fill(path.join(run,'research-output'));validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run)));
 const name=mode==='json'?'release-recommendation.json':PRODUCTION_RESEARCH_ARTIFACTS.at(-1),file=path.join(run,'research-output',name);
 if(mode==='empty')fs.writeFileSync(file,'');
 else if(mode==='json')fs.writeFileSync(file,'invalid JSON');
 else{fs.renameSync(file,file+'.preserved');fs.symlinkSync(file+'.preserved',file);}
 const child=runImporter(run);assert.notEqual(child.status,0);noImportedOutputs(run);
});
for(const index of [0,PRODUCTION_RESEARCH_ARTIFACTS.length-1])check(`exclusive creation preserves a redirect raced at reservation ${index+1}`,()=>{
 const run=fixture('reservation-race-'+index);fill(path.join(run,'research-output'));validateProductionResearchHandoff(parseProductionPreparationPaths(printed(run)));
 const sentinel=path.join(run,'protected-race-sentinel.txt'),content=Buffer.from('Protected race sentinel; no truncation permitted.\n'),destination=path.join(run,PRODUCTION_RESEARCH_ARTIFACTS[index]),marker=path.join(run,'race-injected.txt'),hook=path.join(run,'inject-race.cjs');
 fs.writeFileSync(sentinel,content,{flag:'wx'});
 fs.writeFileSync(hook,`const fs=require('node:fs'),original=fs.openSync;let injected=false;fs.openSync=function(file,flags,...rest){if(!injected&&flags==='wx'&&file===process.env.HANDBOOK_IMPORT_RACE_DEST){injected=true;fs.symlinkSync(process.env.HANDBOOK_IMPORT_RACE_SENTINEL,file);fs.writeFileSync(process.env.HANDBOOK_IMPORT_RACE_MARKER,'injected\\n',{flag:'wx'});}return original.call(this,file,flags,...rest);};\n`,{flag:'wx'});
 const child=runImporter(run,{env:{NODE_OPTIONS:`--require=${JSON.stringify(hook)}`,HANDBOOK_IMPORT_RACE_DEST:destination,HANDBOOK_IMPORT_RACE_SENTINEL:sentinel,HANDBOOK_IMPORT_RACE_MARKER:marker}});
 assert.notEqual(child.status,0);assert.match(child.stderr,/EEXIST/);assert.equal(fs.readFileSync(marker,'utf8'),'injected\n');assert.equal(fs.readlinkSync(destination),sentinel);assert.equal(sha256(fs.readFileSync(sentinel)),sha256(content));
 for(const [position,name]of PRODUCTION_RESEARCH_ARTIFACTS.entries())if(position!==index){const entry=present(path.join(run,name));if(position<index){assert(entry?.isFile());assert.equal(entry.size,0,'No report bytes may be written before every reservation succeeds');}else assert.equal(entry,null);}
});
check('failed, duplicate, mismatched and missing printed paths fail closed',()=>{
 const run=path.join(output,'uncreated');for(const text of [printed(run).replace('status=0','status=1'),printed(run)+`weekly_handbook_run_dir=${run}\n`,printed(run).replace(run+'/research-output',run+'/wrong'),printed(run).replace(/^weekly_handbook_run_dir=.*\n/m,'')])assert.throws(()=>parseProductionPreparationPaths(text));assert(!fs.existsSync(run));
});
const report={schemaVersion:1,status:results.every(row=>row.status==='passed')?'passed':'failed',kind:'production-import-handoff-fixtures',output,results,sourceHashes:{helper:sha256(helperSource),importer:sha256(importer),evidenceContracts:sha256(fs.readFileSync(new URL('./lib/evidence-contracts.mjs',import.meta.url))),test:sha256(fs.readFileSync(new URL(import.meta.url)))},reviewStarted:false,helpersLaunched:false,actualImporterInvocations,limitations:['Only the actual extracted importer function is invoked; no preparation/finalization helper or live review runs. A race at a later reservation preserves earlier empty exclusive reservations as failed-run evidence, without writing report bytes.']};
save(path.join(output,'results.json'),report);console.log(JSON.stringify(report,null,2));if(report.status!=='passed')process.exitCode=1;

/** Resolve retained changelog proof from approved edition metadata, never a guessed version path. */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export function approvedChangelogEvidence(bookRoot,manifest){
 const root=fs.realpathSync(bookRoot);
 const resolve=(ref,label)=>{
  const value=typeof ref==='string'?{path:ref}:ref;
  assert(value&&typeof value.path==='string',`Approved ${label} metadata missing`);
  assert(!path.isAbsolute(value.path)&&!value.path.split(/[\\/]/).includes('..'),`Unsafe approved ${label} path`);
  const file=path.resolve(root,value.path);assert(file.startsWith(root+path.sep)&&fs.realpathSync(file)===file&&fs.lstatSync(file).isFile(),`Approved ${label} must be a regular owned file`);
  const sha256=hash(file);if(value.sha256!==undefined)assert.equal(sha256,value.sha256,`Approved ${label} hash mismatch`);
  return {path:file,relative:value.path,sha256,data:JSON.parse(fs.readFileSync(file,'utf8'))};
 };
 const decision=resolve(manifest.candidateEvidence?.changelogDecision??manifest.changelog?.decision??manifest.changelog?.pdfDecision,'changelog decision');
 const validation=resolve(manifest.candidateEvidence?.lightValidation??manifest.candidate_validation,'Daytime validation');
 assert.equal(decision.data.status,'passed','Approved changelog decision did not pass');
 assert.equal(validation.data.status,'passed','Approved Daytime validation did not pass');
 assert.equal(validation.data.artifactSha256,manifest.sha256,'Approved Daytime validation PDF mismatch');
 assert.deepEqual(validation.data.failures,[],'Approved Daytime validation has failures');
 assert.equal(validation.data.changelogDecision?.decisionStatus,'passed');
 assert.equal(validation.data.changelogDecision?.includeChangelog,decision.data.includeChangelog,'Approved changelog presence mismatch');
 assert.equal(validation.data.changelogDecision?.expectedEntryCount,decision.data.entryCount,'Approved changelog entry count mismatch');
 return {decision,validation};
}

export function prepareClaudeFixtureText(manuscript,{approvedDecision,editionLabel,bodyNote}){
 const heading=/^# Changelog\s*$/gm,count=[...manuscript.matchAll(heading)].length;
 assert.equal((manuscript.match(/^edition: .+$/gm)??[]).length,1,'Expected exactly one Claude edition metadata line');
 assert.equal(approvedDecision.status,'passed','Approved Claude changelog decision required');
 if(approvedDecision.includeChangelog===true){
  assert.equal(approvedDecision.requiredPdfState?.changelogPages,1,'Approved historical changelog page required');
  assert(approvedDecision.entryCount>0&&approvedDecision.expectedEntries?.length===approvedDecision.entryCount,'Approved historical changelog entries required');
  const marker='\n<pagebreak>\n\n# Changelog\n';
  assert.equal(count,1,'Expected one approved terminal Claude changelog');
  assert.equal(manuscript.split(marker).length,2,'Expected approved terminal Claude changelog marker');
  const [body,tail]=manuscript.split(marker);assert(!/^# /m.test(tail),'Claude changelog is not terminal');manuscript=body;
 }else{
  assert.equal(approvedDecision.status,'passed');assert.equal(approvedDecision.includeChangelog,false,'Approved changelog presence decision missing');
  assert.equal(approvedDecision.requiredPdfState?.changelogPages,0,'Approved no-changelog state missing');
  assert.equal(approvedDecision.entryCount,0);assert.deepEqual(approvedDecision.expectedEntries,[]);
  assert.equal(count,0,'Unexpected Claude changelog contradicts approved decision');
 }
 return manuscript.replace(/^edition: .+$/m,'edition: '+editionLabel)+'\n\n'+bodyNote+'\n';
}

/** Remove only the approved terminal Python changelog from a synthetic fixture copy. */
export function prepareReportlabFixtureText(source,{approvedDecision}){
 assert.equal(approvedDecision.status,'passed','Approved ReportLab changelog decision required');
 const marker="    story.extend([SetNextRunningHead('Changelog'),\n";
 const count=source.split(marker).length-1;
 if(approvedDecision.includeChangelog===false){
  assert.equal(approvedDecision.requiredPdfState?.changelogPages,0);
  assert.equal(approvedDecision.entryCount,0);assert.deepEqual(approvedDecision.expectedEntries,[]);
  assert.equal(count,0,'Unexpected historical ReportLab changelog');return source;
 }
 assert.equal(approvedDecision.includeChangelog,true);
 assert.equal(approvedDecision.requiredPdfState?.changelogPages,1);
 assert(approvedDecision.entryCount>0&&approvedDecision.expectedEntries?.length===approvedDecision.entryCount,'Approved historical ReportLab entries required');
 assert.equal(count,1,'Expected one approved terminal ReportLab changelog');
 const start=source.indexOf(marker),end=source.indexOf('    return story\n',start);
 assert(end>start&&end===source.lastIndexOf('    return story\n'),'ReportLab changelog must precede the final story return');
 const block=source.slice(start,end);
 assert(block.includes("heading('Changelog',1)")&&block.endsWith(',SMALL)])\n'),'Unexpected approved terminal ReportLab changelog shape');
 for(const entry of approvedDecision.expectedEntries)for(const field of ['category','text','rationale'])assert(block.includes(entry[field]),'Approved ReportLab changelog entry missing: '+field);
 return source.slice(0,start)+source.slice(end);
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=directory=>fs.readdirSync(directory).sort().flatMap(name=>{
 const p=path.join(directory,name),s=fs.lstatSync(p);
 return s.isDirectory()?files(p):s.isFile()?[p]:[];
});

/** Lossless export representation; originals remain available by exact hash. */
export function compactReaderFixtureEvidence(root,passed){
 const result={kind:'reader-fixture-duplicate-payload-references',schemaVersion:1,
  status:passed?'compacted':'retained-failed-evidence',references:[],savedBytes:0,
  reconstruction:'Copy duplicateOf to path, verify bytes and sha256, restore mode before inspecting reader fixtures.'};
 if(!passed)return result;
 const canonical=path.join(root,'book-build'),readers=path.join(root,'reader-tests');
 if(!fs.existsSync(canonical)||!fs.existsSync(readers))throw Error('Complete successful fixture trees required');
 const bySize=new Map();
 for(const p of files(canonical)){
  const size=fs.statSync(p).size;if(!bySize.has(size))bySize.set(size,[]);bySize.get(size).push(p);
 }
 const hashes=new Map();
 for(const p of files(readers)){
  const stat=fs.statSync(p);if(!stat.size||!bySize.has(stat.size))continue;
  const digest=hash(p),match=bySize.get(stat.size).find(candidate=>{
   if(!hashes.has(candidate))hashes.set(candidate,hash(candidate));return hashes.get(candidate)===digest;
  });
  if(match){result.references.push({path:path.relative(root,p),duplicateOf:path.relative(root,match),sha256:digest,bytes:stat.size,mode:stat.mode&0o777});result.savedBytes+=stat.size;}
 }
 // Persist reconstruction identities before removing only proven duplicate copies.
 const manifest=path.join(root,'reader-fixture-payload-references.json');
 fs.writeFileSync(manifest,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 for(const row of result.references){
  const p=path.join(root,row.path),source=path.join(root,row.duplicateOf);
  if(hash(source)!==row.sha256||hash(p)!==row.sha256)throw Error('Fixture payload drift before export');
  fs.unlinkSync(p);
 }
 return result;
}

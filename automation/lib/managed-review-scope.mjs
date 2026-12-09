/** Initialize the fixed managed worker before collection modules derive IDs. */
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../..');
const file=path.join(root,'managed-inputs.json');
if(process.platform==='linux'&&fs.existsSync(file)){
 const contract=JSON.parse(fs.readFileSync(file));
 if(!contract.publicScope)throw Error('Frozen public scope transport required for managed fixtures');
 process.env.HANDBOOK_PUBLIC_SCOPE=path.resolve(root,contract.publicScope.receipt);
 process.env.HANDBOOK_PUBLIC_SCOPE_SHA256=contract.publicScope.sha256;
}

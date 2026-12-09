/** Candidate-browser transport. Routed responses are never wire-HTTP evidence. */
import {readFile, lstat, readdir, realpath} from 'node:fs/promises';
import {resolve, relative, isAbsolute, extname} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';

const assert=(ok,message)=>{if(!ok)throw Error(message);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const inside=(root,file)=>{const path=relative(root,file);return path===''||(!path.startsWith('..')&&!isAbsolute(path));};
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.pdf':'application/pdf','.md':'text/markdown; charset=utf-8','.json':'application/json; charset=utf-8'};

async function pinTree(directory,files) {
 for(const name of (await readdir(directory)).sort()) {
  const file=resolve(directory,name),stat=await lstat(file);
  assert(!stat.isSymbolicLink(),'Browser fixture contains a symbolic link: '+file);
  if(stat.isDirectory())await pinTree(file,files);
  else {assert(stat.isFile(),'Browser fixture contains an unsupported file: '+file);files.set(file,{sha256:digest(await readFile(file)),bytes:stat.size});}
 }
}

/** Exported for negative tests; only frozen regular files beneath site are served. */
export async function resolveSiteResponse({site,pins,url,method='GET'}) {
 assert(method==='GET'||method==='HEAD','Unsupported fixture request method');
 const decoded=decodeURIComponent(new URL(url).pathname);
 assert(!decoded.includes('\0')&&!decoded.includes('\\'),'Invalid fixture URL');
 let file=resolve(site,'.'+decoded);
 assert(inside(site,file),'Fixture URL escapes site');
 if((await lstat(file)).isDirectory())file=resolve(file,'index.html');
 assert(await realpath(file)===file&&pins.has(file),'Fixture URL is not a frozen regular file');
 const bytes=await readFile(file),pin=pins.get(file);
 assert(digest(bytes)===pin.sha256&&bytes.length===pin.bytes,'Frozen browser fixture changed: '+file);
 return {status:200,headers:{'content-type':MIME[extname(file)]??'application/octet-stream','cache-control':'no-store'},body:method==='HEAD'?Buffer.alloc(0):bytes,file,sha256:pin.sha256,bytes:pin.bytes};
}

/** Explicit mode only: a failed TCP bind is never silently replaced by routing. */
export async function createBrowserTransport({site,mode='tcp'}) {
 assert(['tcp','playwright-route'].includes(mode),'Unknown browser transport');
 assert(isAbsolute(site)&&await realpath(site)===resolve(site),'Browser site must be an explicit non-redirecting directory');
 const pins=new Map();await pinTree(site,pins);
 const requests=[],blocked=[],failures=[];
 let server,origin='https://handbook-candidate.invalid';
 const responseFor=async(url,method)=>{
  try {
   const response=await resolveSiteResponse({site,pins,url,method});
   requests.push({url,method,status:200,mime:response.headers['content-type'],sha256:response.sha256,bytes:response.bytes});
   return response;
  }catch(error){failures.push({url,method,error:error.message});return {status:404,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'},body:Buffer.from('Not found')};}
 };
 if(mode==='tcp') {
  server=createServer(async(request,response)=>{
   const served=await responseFor(new URL(request.url,origin).href,request.method);
   response.writeHead(served.status,served.headers);response.end(served.body);
  });
  try {await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});}
  catch(error){server.close();throw error;}
  origin='http://127.0.0.1:'+server.address().port;
 }
 const initializeContext=async context=>{
  await context.route('**/*',async route=>{
   const request=route.request(),url=request.url();
   if(url.startsWith('data:'))return route.continue();
   if(new URL(url).origin!==origin){blocked.push({url,reason:'outside candidate origin'});return route.abort('blockedbyclient');}
   if(mode==='tcp')return route.continue();
   const response=await responseFor(url,request.method());
   return route.fulfill({status:response.status,headers:response.headers,body:response.body});
  });
 };
 return {
  mode,origin,initializeContext,
  wireHttpVerified:mode==='tcp',
  evidenceScope:mode==='tcp'?'local TCP HTTP candidate proof':'Playwright-intercepted synthetic HTTP responses; no TCP, server, deployment or wire HTTP proof',
  pins:Object.fromEntries(pins),requests,blocked,failures,
  async fetchIdentity({page,context,url}) {
   if(mode==='tcp') {
    const response=await context.request.get(url),bytes=await response.body();
    return {status:response.status(),mime:response.headers()['content-type'],sha256:digest(bytes),bytes:bytes.length,body:bytes,wireHttpVerified:true};
   }
   const identity=await page.evaluate(async url=>{
    const response=await fetch(url),bytes=await response.arrayBuffer();
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(value=>value.toString(16).padStart(2,'0')).join('');
    return {status:response.status,mime:response.headers.get('content-type'),sha256:hash,bytes:bytes.byteLength};
   },url);
   return {...identity,wireHttpVerified:false};
  },
  async close(){if(server?.listening)await new Promise(done=>server.close(done));}
 };
}

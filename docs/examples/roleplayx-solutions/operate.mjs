// Run only from the private RC2 directory. Never save credentials or packages in git.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const [mode='check',...keys]=process.argv.slice(2);
assert(['check','validate','import','catalog'].includes(mode));
const load=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const manifest=load('manifest.json');
const index=new Map(manifest.map(item=>[item.key,item]));
assert.equal(index.size,14);
for(const key of index.keys())assert(/^[a-z0-9-]+$/.test(key));
assert.equal(new Set(keys).size,keys.length);
assert(keys.every(k=>index.has(k)));
if(mode==='check'){
 const child=spawnSync(process.execPath,['prepare.mjs','check'],{stdio:'inherit'});
 assert.equal(child.status,0);
 process.exit(0);
}
const base=new URL(process.env.ROLEPLAYX_APP_URL);
assert(base.protocol==='https:' && base.href===base.origin+'/' && !base.username && !base.password);
async function request(route,body){
 const headers={Accept:'application/json'};
 if(body){
  const token=process.env.ROLEPLAYX_OPERATOR_TOKEN;
  if(!token)throw Error('Operator token required for validation or import');
  headers.Authorization='Bearer '+token;
  headers['Content-Type']='application/json';
 }
 const response=await fetch(new URL(route,base),{method:body?'POST':'GET',headers,
  body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))throw Error(route+' returned '+response.status);
 if(!body)assert.equal(response.headers.get('access-control-allow-origin'),'*');
 return response.json();
}
if(mode==='catalog'){
 const live=await request('/api/scenarios/solution-catalog');
 const expected=load('approvals.json');
 assert(Array.isArray(live.cases) && Array.isArray(expected));
 assert.equal(live.cases.length,expected.length);
 assert.equal(new Set(live.cases.map(x=>x.key)).size,expected.length);
 for(const item of expected){
  assert(index.has(item.key));
  const match=live.cases.find(x=>x.key===item.key);
  if(!match || Object.keys(match).length!==4 || item.scenarioId!==match.scenarioId ||
   item.versionId!==match.versionId || !Array.isArray(match.languages) ||
   [...item.languages].sort().join()!==[...match.languages].sort().join())throw Error('Catalog mismatch for '+item.key);
 }
 console.log(expected.length ? expected.length+' approved catalog entries verified' : 'No approved links. Launch remains disabled.');
 process.exit(expected.length?0:2);
}
assert(keys.length,'Supply one or more manifest keys explicitly');
if(mode==='import')assert.equal(process.env.ROLEPLAYX_CONFIRMED_ORIGIN,base.origin);
const jobs=[];
for(const key of keys){
 const body=load('request-'+key+'.json');
 const pkg=load(index.get(key).package);
 if(JSON.stringify(body.package)!==JSON.stringify(pkg))throw Error('Regenerate request for '+key);
 assert.equal(pkg.version,'1.0.0-rc.2');
 assert.equal(pkg.provenance.sourcePackageId,'roleplayx-solutions-'+key);
 const file='response-'+key+'.json';
 if(mode==='import')assert(!fs.existsSync(file),'Existing receipt for '+key);
 const data=await request('/api/content/import/validate',body);
 assert(data.valid===true && data.package.scenarioCount===1 &&
  data.package.contentVersion===pkg.version && data.package.sourcePackageId===pkg.provenance.sourcePackageId &&
  data.target.organizationId===body.organizationId && data.target.categoryId===body.categoryId);
 jobs.push({key,file,body});
 console.log('Validated',key);
}
if(mode==='import')for(const {key,file,body} of jobs){
 const receipt=await request('/api/content/import',body);
 fs.writeFileSync(file,JSON.stringify(receipt,null,2),{flag:'wx',mode:0o600});
 assert(receipt.scenarios?.length===1 && receipt.scenarios[0].sourceScenarioKey===key &&
  receipt.scenarios[0].scenario?.id && receipt.scenarios[0].publishedVersion?.id && receipt.scenarios[0].criteriaSet?.id);
 console.log('Receipt saved for',key);
}

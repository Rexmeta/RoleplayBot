// Dependency-free, read-only tracked-tree inventory. Run from repository root:
// node scripts/refactor-audit.mjs > refactor-audit.json (store output outside Git).
import { execFileSync } from 'node:child_process';
const raw = execFileSync('git', ['ls-tree', '-r', '-l', '-z', 'HEAD'], {maxBuffer: 64 * 1024 * 1024}).toString('utf8');
const entries = raw.split('\0').filter(Boolean).map(line => {
  const tab = line.indexOf('\t');
  const [mode, type, sha, size] = line.slice(0, tab).trim().split(/\s+/);
  return {path: line.slice(tab+1), mode, type, sha, bytes: Number(size)};
}).filter(x => x.type === 'blob');
const sum = rows => rows.reduce((n,x)=>n+x.bytes,0);
const source = entries.filter(x=>/^(client\/src|server|shared)\//.test(x.path)&&/\.(ts|tsx|js|jsx)$/.test(x.path)&&!(/__tests__|\.test\.|\.spec\./.test(x.path)));
const images = entries.filter(x=>/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(x.path));
const byHash = new Map();
const byDirectory = new Map();
for (const entry of entries) {
  const group=byHash.get(entry.sha)??[];
  group.push(entry);
  byHash.set(entry.sha,group);
  const dir=entry.path.split('/')[0];
  const stats=byDirectory.get(dir)??{files:0,bytes:0};
  stats.files++; stats.bytes+=entry.bytes;
  byDirectory.set(dir,stats);
}
const duplicates=[...byHash.values()].filter(g=>g.length>1&&g[0].bytes>0).map(g=>({paths:g.map(x=>x.path),bytesPerFile:g[0].bytes,redundantBytes:(g.length-1)*g[0].bytes}));
const largest=rows=>[...rows].sort((a,b)=>b.bytes-a.bytes).slice(0,30).map(({path,bytes})=>({path,bytes}));
console.log(JSON.stringify({commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),trackedFiles:entries.length,trackedBytes:sum(entries),sourceFiles:source.length,sourceBytes:sum(source),imageFiles:images.length,imageBytes:sum(images),directories:Object.fromEntries(byDirectory),largestSource:largest(source),largestFiles:largest(entries),exactDuplicateBlobs:duplicates,limitations:['HEAD only, not working tree or Git history','Identical blobs are not necessarily unused','No runtime, dependency reachability, or code-block duplication measurement']},null,2));

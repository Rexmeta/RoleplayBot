// Run from the RoleplayX-Web checkout. No dependencies. Dry-run unless --apply is set.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const fixture = path.dirname(fileURLToPath(import.meta.url));
const read = p=>fs.readFileSync(p,'utf8');
const target='components/solution-launch.tsx';
const text=read(target);
const stories=JSON.parse(read(path.join(fixture,'solution-stories.json')));
const briefs=JSON.parse(read('messages/cases.json'));
const names=['solution-stories.json','solution-story.tsx','solution-story.module.css'];
assert.equal(briefs.length,14);
assert.equal(new Set(briefs.map(b=>b.key)).size,14);
assert.equal(Object.keys(stories.cases).length,14);
for(const {key,locales} of briefs){
 const row=stories.cases[key];
 assert(row,key);
 for(const lang of ['ko','en','zh','ja']){
  assert(locales[lang] && row[lang]?.length===3 && row[lang].every(s=>s.trim()) && stories.labels[lang].length===11, key+' '+lang);
 }
 assert([row.before,row.after].every(n=>Number.isInteger(n)&&n>=0&&n<=20));
}
if(text.includes('<SolutionStory ')){
 for(const name of names) assert.equal(read(path.join('components',name)),read(path.join(fixture,name)));
 console.log('Already installed.');
 process.exit(0);
}
assert.equal(text.split('return <aside').length,2);
assert.equal(text.split('</aside>').length,2);
assert(text.includes('entry.key') && text.includes('LiveSolution') && !text.includes("'use client'"));
for(const name of names)assert(!fs.existsSync(path.join('components',name)),name+' already exists');
const patched="import {SolutionStory} from './solution-story';\n"+text
 .replace('return <aside','return <><SolutionStory caseKey={entry.key} lang={lang}/><aside')
 .replace('</aside>','</aside></>');
if(process.argv.includes('--apply')){
 for(const name of names)fs.copyFileSync(path.join(fixture,name),path.join('components',name),fs.constants.COPYFILE_EXCL);
 fs.writeFileSync(target,patched);
 console.log('Installed before the existing brief. Run the marketing build and export checks.');
}else console.log('14 cases × 4 languages match. Pass --apply to install.');

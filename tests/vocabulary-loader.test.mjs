import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createVocabularyLoader} from '../src/vocabulary-engine/loader.js';
let calls=0;
const loader=createVocabularyLoader({fetcher:async url=>{calls++;return {ok:true,json:async()=>JSON.parse(await readFile(new URL('../public'+url,import.meta.url),'utf8'))};}});
const catalog=await loader.catalog();assert.equal(calls,1);
const ids=new Set();let lessons=0;
for(const c of catalog.collections)for(const t of c.topics){let count=0;for(const l of t.lessons){const before=calls;const a=await loader.lesson(c.id,t.id,l.id);assert.equal(calls,before+1);await loader.lesson(c.id,t.id,l.id);assert.equal(calls,before+1);assert.ok(a.items.length>=20&&a.items.length<=30);for(const i of a.items){assert.ok(i.ko&&i.vi&&!ids.has(i.id));ids.add(i.id);}count+=a.items.length;lessons++;}assert.equal(count,t.count);}
assert.equal(ids.size,9000);assert.equal(lessons,359);await assert.rejects(loader.lesson('invalid','x','x'));console.log(`PASS: ${lessons} lessons, ${ids.size} unique IDs, lazy loading and cache`);

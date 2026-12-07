import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {hanjaQuiz,relatedHanja} from '../src/vocabulary-engine/hanja.js';
const c=JSON.parse(await readFile('public/vocabulary/catalog.json')).collections.find(x=>x.id==='topik-hanja');let n=0,b=0,q=0;
for(const t of c.topics)for(const l of t.lessons){b++;const {items}=JSON.parse(await readFile('public/vocabulary/'+l.path));for(const x of items){assert.ok(x.hanja&&x.han_viet&&x.ko);n++;for(const m of ['hanja-ko','hanja-vi']){const a=hanjaQuiz(x,items,m);assert.ok(a.prompt&&a.answer);assert.equal(a.options.length,4);assert.equal(new Set(a.options).size,4);assert.ok(a.options.includes(a.answer));q++;}for(const y of relatedHanja(x,items)){assert.notEqual(x.id,y.id);assert.ok([...x.hanja].some(ch=>y.hanja.includes(ch)));}}}assert.equal(n,1900);assert.equal(b,76);console.log({n,b,q});

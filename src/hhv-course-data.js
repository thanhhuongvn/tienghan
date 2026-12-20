// Pure data helpers. The private course and bank are supplied by the existing authenticated endpoint.
const norm = v => String(v ?? '').normalize('NFC').trim().toLowerCase()
export const foundation = w => /^topik-hanja-\d+$/.test(w?.id || '')
export function validCourse(data) {
 const c=data?.hhv_course
 if (!c || c.publication!=='member'||c.groups?.length!==150) return false
 const ids=new Set()
 for(let day=1;day<=30;day++){
  const gs=c.groups.filter(g=>g.day===day)
  if(gs.length!==5||gs.some(g=>g.items?.length!==10))return false
  for(const g of gs) for(const i of g.items){
   if(!i.id||ids.has(i.id)||!i.ko||!i.han_viet||!i.vi||!i.course_root_ids?.length)return false
   if(!i.root_ids.every(r=>data.roots[r]||c.supplemental_roots?.[r]))return false
   ids.add(i.id)
  }
 }
 return ids.size===1500
}
export function createHhvData(data) {
 if(!validCourse(data))return null
 const c=data.hhv_course, words={},roots={},priority=new Map()
 for(const [id,w] of Object.entries(data.words))words[id]={
  id,ko:w.ko,han_viet:norm(w.han_viet),vi:w.vi,root_ids:[...new Set(w.parts.map(p=>p.root_id))]
 }
 for(const [id,r] of Object.entries({...data.roots,...c.supplemental_roots}))roots[id]={
  id,ko:[...new Set(r.readings_ko)].join(', '),han_viet:[...new Set(r.readings_vi.map(norm))].join(', '),
  meaning:r.meaning_vi_candidate,word_ids:[...new Set(r.word_ids)].filter(x=>words[x])
 }
 for(const i of c.supplemental_words||[]){
  const id='hhv-extra:'+i.id
  words[id]={id,ko:i.ko,han_viet:norm(i.han_viet),vi:i.vi,root_ids:i.root_ids}
  for(const r of i.root_ids)if(roots[r]&&!roots[r].word_ids.includes(id))roots[r].word_ids.push(id)
  priority.set(id,1500)
 }
 c.groups.flatMap(g=>g.items).forEach((i,p)=>{
  const k=i.bank_word_id
  if(k&&words[k]&&!priority.has(k))priority.set(k,p)
  else if(!k){
   const key=Object.keys(words).find(id=>id.startsWith('hhv-extra:')&&words[id].ko===i.ko&&words[id].han_viet===norm(i.han_viet)&&words[id].root_ids.join('|')===i.root_ids.join('|'))
   if(key)priority.set(key,p)
  }
 })
 const compare=(a,b,rid)=>{
  const wa=words[a],wb=words[b]
  if(!wa||!wb)return wa?-1:wb?1:0
  const pref=c.priority_by_root?.[rid]||[]
  const ix=w=>pref.includes(w.ko)?pref.indexOf(w.ko):100
  const tier=w=>priority.has(w.id)?(foundation(w)?0:1):foundation(w)?2:3
  return ix(wa)-ix(wb)||tier(wa)-tier(wb)||(priority.get(a)??99999)-(priority.get(b)??99999)||wa.ko.length-wb.ko.length||wa.ko.localeCompare(wb.ko,'ko')||a.localeCompare(b)
 }
 function related(id) {
  const root=roots[id]
  if(!root)return []
  const ids=id==='U5F3A'||id==='U5F37'?[...new Set([...(roots.U5F3A?.word_ids||[]),...(roots.U5F37?.word_ids||[])])]:root.word_ids
  const seen=new Set()
  return ids.filter(k=>words[k]).sort((a,b)=>compare(a,b,id)).filter(k=>{const w=words[k],key=w.ko+'|'+w.han_viet+'|'+w.root_ids.join('|');if(seen.has(key))return false;seen.add(key);return true})
 }
 return {course:c,words,roots,priority,compare,related,groupsForDay:day=>c.groups.filter(g=>g.day===day).sort((a,b)=>a.order-b.order)}
}

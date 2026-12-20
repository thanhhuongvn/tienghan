import './hhv-course.css'
import {createHhvData} from './hhv-course-data.js'
const e = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const norm = v => String(v ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ')
const label = (ko,hv)=>e(ko)+' ('+e(hv)+')'
const action=(a,t,opt='')=>`<button type="button" data-action="${a}" ${opt.includes('primary')?'class="primary"':''} ${opt.includes('disabled')?'disabled':''}>${t}</button>`
const shuffle = a => {a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
export function mountHhvCourse(shell, data, {storage=localStorage,storageKey='huongiu_hhv_progress_v1'}={}) {
 const D=createHhvData(data)
 if(!D){shell.textContent='Chương trình Hán Hàn Việt đang được chuẩn bị.';return}
 const {roots,words,course}=D
 shell.innerHTML='<div class="phone"><header><div class="brand">HUONGIU</div><h2>HÁN HÀN VIỆT</h2></header><div class="screen" aria-live="polite"></div></div>'
 const screen=shell.querySelector('.screen')
 let saved={}
 try{saved=JSON.parse(storage.getItem(storageKey)||'{}')||{}}catch{}
 let day=Math.max(1,Math.min(30,Number(saved.day)||1)),gi=0,groups=D.groupsForDay(day),all=groups.flatMap(g=>g.items),mode='ko',tab='map',view='study',lookup=null,lp=0,trail=[],selectedWord=null,picker=false,notice='',revealed=new Set()
 let mastered=new Set(Array.isArray(saved.mastered)?saved.mastered:[]),wrong=new Set(Array.isArray(saved.wrong)?saved.wrong:[])
 let direction='ko',queue=[],pos=0,opened=false,graded=false,answerText='',opts=[],selected=null,isReview=false
 function save(){try{storage.setItem(storageKey,JSON.stringify({day,mastered:[...mastered],wrong:[...wrong]}))}catch{}}
 function mark(w,ok){if(ok){mastered.add(w.id);wrong.delete(w.id)}else{mastered.delete(w.id);wrong.add(w.id)}save()}
 const dayWrong=()=>all.filter(i=>wrong.has(i.id))
 const dayMastered=()=>all.filter(i=>mastered.has(i.id)).length
 const modeButtons=(values,current,attr)=>`<div class="modes">${values.map(([k,t])=>`<button type="button" data-${attr}="${k}" class="${current===k?'active':''}" aria-pressed="${current===k}">${t}</button>`).join('')}</div>`
 const rootLabel=id=>roots[id]?label(roots[id].ko,roots[id].han_viet):'Gốc liên quan'
 const strip=()=>`<div class="lesson"><div><strong>Ngày ${String(day).padStart(2,'0')} / 30</strong><small>5 gốc · 50 từ · Đã nhớ ${dayMastered()}/50</small></div>${view==='lookup'?action('return','Về bài học'):''}</div>`
 const selector=()=>`<div class="actions">${action('day-prev','←',day===1?'disabled':'')}<select class="day-select" data-day-select aria-label="Chọn ngày học">${Array.from({length:30},(_,i)=>`<option value="${i+1}" ${day===i+1?'selected':''}>Ngày ${String(i+1).padStart(2,'0')}</option>`).join('')}</select>${action('day-next','→',day===30?'disabled':'')}</div>`
 const tabs=()=>`<div class="tabs" aria-label="Chế độ học">${[['map','Sơ đồ'],['flash','Thẻ từ'],['quiz','Trắc nghiệm'],['type','Gõ từ']].map(([k,t])=>`<button type="button" data-tab="${k}" aria-pressed="${tab===k}" class="${tab===k?'active':''}">${t}</button>`).join('')}</div>`
 const rootBtns=()=>`<div class="roots" aria-label="5 gốc từ trong ngày">${groups.map((g,i)=>`<button type="button" data-group="${i}" class="${i===gi?'active':''}" aria-pressed="${i===gi}" aria-label="${e(g.ko+' '+g.lesson_han_viet+' '+g.meaning)}"><strong>${e(g.ko)}</strong><small>(${e(g.lesson_han_viet)})</small></button>`).join('')}</div>`
 function graph(list,ko,hv,isLookup,mixed=null){
  const pairs=Math.max(1,Math.ceil(list.length/2)),rc=pairs%2===0?pairs+1:pairs
  const row=i=>pairs===1?1:1+Math.round(Math.floor(i/2)*(rc-1)/(pairs-1))
  const lines=list.map((_,i)=>`<line x1="50" y1="50" x2="${i%2?83:17}" y2="${(row(i)-.5)*100/rc}" stroke="#a4cdbd" stroke-width="1.1" vector-effect="non-scaling-stroke"/>`).join('')
  return `<div class="network" style="grid-template-rows:repeat(${rc},minmax(76px,1fr))"><svg class="lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg><div class="core" style="grid-row:${Math.ceil(rc/2)}"><strong>${e(ko)}</strong><span>(${e(hv)})</span></div>${list.map((w,i)=>{
   const on=isLookup||mode==='all'||revealed.has(w.id),k=on||mode==='ko',v=on||mode==='vi'
   const tag=mixed&&mixed.find(r=>w.course_root_ids.includes(r.id))
   return `<button type="button" class="word" style="grid-column:${i%2?3:1};grid-row:${row(i)}" data-word="${e(w.id)}" ${isLookup?'':`aria-pressed="${on}"`}>${k?`<strong>${e(w.ko)}</strong>`:'<span class="masked">Mở tiếng Hàn</span>'}${on?`<span class="hv">(${e(w.han_viet)})</span>`:''}${v?`<span class="vi">${e(w.vi)}</span>`:''}${!on&&mode==='ko'?'<span class="masked">Mở nghĩa</span>':''}${tag&&on?`<span class="root-tag">${e(tag.label)}</span>`:''}</button>`
  }).join('')}</div>`
 }
 function sortedStudy(g) {
  // Keep ten curated words, with foundation words first; Day 01 has pedagogical hand ordering.
  const pref=course.priority_by_root?.[g.roots[0].id]||[]
  const index=w=>pref.includes(w.ko)?pref.indexOf(w.ko):100
  return [...g.items].sort((a,b)=>index(a)-index(b)||Number(/^topik-hanja-\d+$/.test(b.bank_word_id||''))-Number(/^topik-hanja-\d+$/.test(a.bank_word_id||'')))
 }
 function groupRoots(g){return g.roots.filter((r,i,arr)=>!(r.id==='U5F37'&&arr.some(x=>x.id==='U5F3A')))}
 function map(){
  const g=groups[gi],rs=groupRoots(g),mixed=rs.length>1?g.roots:null
  const pick=picker?`<div class="root-picker"><strong>Chọn gốc để tra cứu</strong>${rs.map(r=>`<button type="button" data-start-root="${e(r.id)}">${rootLabel(r.id)} — ${e(r.label)}</button>`).join('')}</div>`:''
  return tabs()+rootBtns()+`<section class="surface"><div class="heading"><strong>${label(g.ko,g.han_viet)}</strong><span class="small">Gốc ${gi+1}/5 · 10 từ</span></div><div class="small">${e(g.meaning)}${mixed?' · Nhóm gồm '+rs.length+' gốc Hán đồng âm':''}</div>${modeButtons([['ko','Hàn → Việt'],['vi','Việt → Hàn'],['all','Hiện cả hai']],mode,'mode')}${graph(sortedStudy(g),g.ko,g.han_viet,false,mixed)}<p class="hint">${mode==='all'?'Xem nghĩa và âm Hán Việt.':'Phán đoán trước, chạm để mở đáp án.'}</p></section>${action('lookup','Tra cứu mở rộng ↗','primary')}${pick}`
 }
 function lookupScreen(){
  const r=roots[lookup],ids=D.related(lookup),page=ids.slice(lp*10,lp*10+10)
  const others=selectedWord?words[selectedWord].root_ids.filter(id=>id!==lookup&&roots[id]&&!(lookup==='U5F3A'&&id==='U5F37')&&!(lookup==='U5F37'&&id==='U5F3A')):[]
  const path=[...trail.map(x=>x.r),lookup].slice(-4)
  return `<section class="surface"><div class="heading"><strong>Tra cứu mở rộng</strong><span class="small">Ưu tiên từ học tập</span></div><div class="path">${path.map(rootLabel).join(' › ')}</div><div class="small">${e(r.meaning||'')} · ${ids.length} từ liên quan</div>${graph(page.map(k=>words[k]),r.ko,r.han_viet,true)}<p class="hint">Chạm vào một từ để chuyển sang gốc liên quan.</p>${others.length>1?`<div class="root-picker">${others.map(id=>`<button type="button" data-jump="${e(id)}">${rootLabel(id)}</button>`).join('')}</div>`:''}${notice?`<div class="status">${e(notice)}</div>`:''}<div class="actions">${action('less','← Từ trước',lp===0?'disabled':'')}<span class="small">${ids.length?lp*10+1:0}–${Math.min((lp+1)*10,ids.length)} / ${ids.length}</span>${action('more','Xem thêm →',(lp+1)*10>=ids.length?'disabled':'primary')}</div></section><div class="actions">${action('back','← Quay lại',trail.length?'':'disabled')}${action('return','Về bài học','primary')}</div><p class="hint">Tra cứu không làm thay đổi tiến độ học.</p>`
 }
 const val=w=>direction==='ko'?w.vi:w.ko
 const matching=w=>all.filter(x=>norm(direction==='ko'?x.ko:x.vi)===norm(direction==='ko'?w.ko:w.vi))
 function resetQuestion(){opened=false;graded=false;answerText='';opts=[];selected=null}
 function start(kind,review=false){tab=kind;queue=review?dayWrong():all.slice();isReview=review;pos=0;resetQuestion()}
 function choices(w){
  if(opts.length)return opts
  const used=new Set(matching(w).map(x=>norm(val(x))))
  const rest=shuffle(all).filter(x=>{const v=norm(val(x));if(used.has(v))return false;used.add(v);return true})
  opts=shuffle([w,...rest.slice(0,3)]);return opts
 }
 function practice(){
  if(pos>=queue.length)return tabs()+`<section class="surface"><strong>${isReview?'Hoàn thành lượt ôn':'Hoàn thành lượt luyện tập'}</strong><p class="small">${dayWrong().length} từ cần ôn lại</p>${action('review','Lặp lại từ chưa thuộc',dayWrong().length?'primary':'disabled')}${action('restart','Luyện lại cả bài')}</section>`
  const w=queue[pos],prompt=tab==='type'||direction==='vi'?w.vi:w.ko;let body=tabs()+`<section class="surface"><div class="heading"><strong>${isReview?'Ôn từ chưa thuộc':{flash:'Thẻ từ',quiz:'Trắc nghiệm',type:'Gõ đáp án'}[tab]}</strong><span class="small">${pos+1}/${queue.length} · Cần ôn: ${dayWrong().length}</span></div><div class="progress"><span style="width:${(pos+1)*100/queue.length}%"></span></div>`
  if(tab!=='type')body+=modeButtons([['ko','Hàn → Việt'],['vi','Việt → Hàn']],direction,'direction')
  if(tab==='flash'){
   const alt=[...new Set(matching(w).map(val))].filter(x=>x!==val(w))
   body+=`<button type="button" class="flash" data-action="flip"><strong>${e(prompt)}</strong>${opened?`<span class="answer">${e(val(w))} (${e(w.han_viet)})</span>${alt.length?`<small>Cũng có thể gặp: ${e(alt.join(' / '))}</small>`:''}`:'<small>Chạm để mở đáp án</small>'}</button><div class="actions">${action('again','Chưa thuộc',opened?'':'disabled')}${action('known','Đã nhớ',opened?'primary':'disabled')}</div>`
  }else if(tab==='quiz'){
   body+=`<div class="flash"><strong>${e(prompt)}</strong></div><div class="options">${choices(w).map((o,i)=>`<button type="button" data-choice="${i}" class="${graded?(norm(val(o))===norm(val(w))?'right':selected===i?'wrong':''):''}" ${graded?'disabled':''}>${e(val(o))}</button>`).join('')}</div>${graded?`<div class="status">${e(answerText)} · ${label(w.ko,w.han_viet)} — ${e(w.vi)}</div>${action('advance','Câu tiếp theo','primary')}`:''}`
  }else{
   body+=`<div class="flash"><strong>${e(prompt)}</strong></div>${graded?`<div class="status">${e(answerText)} · ${label(w.ko,w.han_viet)}</div>${action('advance','Câu tiếp theo','primary')}`:'<input data-hhv-input aria-label="Nhập từ tiếng Hàn" placeholder="Nhập tiếng Hàn" lang="ko" autocomplete="off">'+action('check','Kiểm tra','primary')}`
  }
  return body+`</section><div class="actions">${action('review','Ôn từ chưa thuộc',dayWrong().length?'':'disabled')}${action('restart','Luyện lại từ đầu')}</div>`
 }
 function render(){screen.innerHTML=strip()+(view==='lookup'?lookupScreen():selector()+(tab==='map'?map():practice()))+`<p class="notice"><strong>Lưu ý:</strong> ${e(course.notice)}</p><p class="hint">Tiến độ được lưu trên trình duyệt này.</p>`}
 function setDay(d){day=Math.max(1,Math.min(30,Number(d)||1));groups=D.groupsForDay(day);all=groups.flatMap(g=>g.items);gi=0;view='study';tab='map';picker=false;revealed.clear();save()}
 function startLookup(r){if(!roots[r])return;view='lookup';lookup=r;lp=0;trail=[];notice='';selectedWord=null;picker=false}
 function goRoot(r){trail.push({r:lookup,p:lp});lookup=r;lp=0;notice='';selectedWord=null}
 function grade(ok,w){graded=true;answerText=ok?'Đúng rồi!':'Cần ôn lại';mark(w,ok)}
 function check(){if(graded)return;const input=screen.querySelector('[data-hhv-input]');if(!input||!input.value.trim()){input?.focus();return}const w=queue[pos];grade(all.some(q=>norm(q.vi)===norm(w.vi)&&norm(q.ko)===norm(input.value)),w);render()}
 shell.addEventListener('change',ev=>{if(ev.target.matches('[data-day-select]')){setDay(ev.target.value);render()}})
 shell.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.matches('[data-hhv-input]')&&!ev.isComposing){ev.preventDefault();check()}})
 shell.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b||b.disabled)return
  const p=b.dataset,a=p.action
  if(p.group!==undefined){gi=Number(p.group);picker=false}
  else if(p.tab){if(p.tab==='map')tab='map';else if(tab!==p.tab){direction=p.tab==='type'?'vi':'ko';start(p.tab)}}
  else if(p.mode){mode=p.mode;revealed.clear()}
  else if(p.direction){direction=p.direction;resetQuestion()}
  else if(p.word){
   if(view==='study'){if(revealed.has(p.word))revealed.delete(p.word);else revealed.add(p.word)}
   else{const ww=words[p.word];if(!ww)return;const rr=ww.root_ids.filter(id=>id!==lookup&&roots[id]&&!(['U5F3A','U5F37'].includes(lookup)&&['U5F3A','U5F37'].includes(id)));if(rr.length===1)goRoot(rr[0]);else{selectedWord=p.word;notice=rr.length?'':'Từ này không có gốc khác để mở.'}}
  }
  else if(p.startRoot)startLookup(p.startRoot)
  else if(p.jump)goRoot(p.jump)
  else if(p.choice!==undefined&&!graded){selected=Number(p.choice);const w=queue[pos];grade(norm(val(opts[selected]))===norm(val(w)),w)}
  else if(a==='day-prev')setDay(day-1)
  else if(a==='day-next')setDay(day+1)
  else if(a==='lookup'){const rs=groupRoots(groups[gi]);if(rs.length===1)startLookup(rs[0].id);else picker=!picker}
  else if(a==='return'){view='study';picker=false}
  else if(a==='less'){lp=Math.max(0,lp-1);notice='';selectedWord=null}
  else if(a==='more'){lp=Math.min(Math.ceil(D.related(lookup).length/10)-1,lp+1);notice='';selectedWord=null}
  else if(a==='back'){const p=trail.pop();if(p){lookup=p.r;lp=p.p;notice='';selectedWord=null}}
  else if(a==='flip')opened=!opened
  else if(a==='again'||a==='known'){mark(queue[pos],a==='known');pos++;resetQuestion()}
  else if(a==='advance'){pos++;resetQuestion()}
  else if(a==='review'){if(dayWrong().length)start(tab,true)}
  else if(a==='restart')start(tab)
  else if(a==='check'){check();return}
  else return
  render()
 })
 render()
}

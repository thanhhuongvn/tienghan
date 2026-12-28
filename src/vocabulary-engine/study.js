import {memberStorage} from '../member-state.js'
import {hanjaQuiz, relatedHanja} from './hanja.js';
import {speakKorean} from './speech.js';
import {attachStudentName} from '../student-identity.js';
export const STORAGE_KEY='topik_v2_new_progress_1';
export const normalize=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ');
export function loadProgress(storage){try{return JSON.parse(storage.getItem(STORAGE_KEY)||'{}')||{}}catch{return {}}}
export function record(progress,id,correct,now=Date.now()){
 const old=progress[id]||{};const streak=correct?(old.streak||0)+1:0;
 return {...progress,[id]:{streak,wrong:!correct,attempts:(old.attempts||0)+1,due:now+(correct?[1,3,7,14,30][Math.min(streak-1,4)]*86400000:600000)}};
}
export function quizOptions(item,items,reverse=false,random=Math.random){
 const key=reverse?'ko':'vi', prompt=reverse?'vi':'ko';
 const answer=normalize(item[key]);const seen=new Set(items.filter(x=>normalize(x[prompt])===normalize(item[prompt])).map(x=>normalize(x[key])));seen.add(answer);const options=[];
 const candidates=items.filter(x=>normalize(x[prompt])!==normalize(item[prompt]));
 for(let i=candidates.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[candidates[i],candidates[j]]=[candidates[j],candidates[i]];}
 for(const x of candidates){const v=normalize(x[key]);if(v&&!seen.has(v)){seen.add(v);options.push(v);if(options.length===3)break;}}
 options.push(answer);for(let i=options.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}return {answer,options};
}
export function mountStudy(root,lesson,vi,{initialMode,identity='',tone='pink',legacyRecord=null,distractorPool=lesson.items}={}){
 const tr=(k,v)=>vi?v:k,el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 const btn=(text,fn,cls='')=>{const b=el('button',text,'v2-study-button '+cls);b.type='button';b.onclick=fn;return b};
 let storage;try{storage=memberStorage()}catch{}
 let progress=loadProgress(storage),mode='list',reverse=false,viewDirection='ko',index=0,flipped=false,filter='all',query='',rate=1,auto=false,round=new Map(),revealed=new Set(),graded=false,finishedAt=null,feedback='',complete=false;
 const statusFor=x=>legacyRecord?({streak:legacyRecord.data.words[x.id]==='mastered'?1:0,wrong:legacyRecord.data.words[x.id]==='review',attempts:legacyRecord.data.words[x.id]?1:0}):progress[x.id]||{};
 const nums=new Map(lesson.items.map((x,i)=>[x.id,i+1]));let order=[...lesson.items],pool=[...order];
 const positionKey='topik_v22_position_'+JSON.stringify(lesson.items.map(x=>x.id));let saved={};try{saved=JSON.parse(storage.getItem(positionKey)||'{}')||{}}catch{}
 const modes=['list','flash','quiz','typing'];if(lesson.items.some(x=>x.hanja&&x.han_viet))modes.push('hanja-ko','hanja-vi','hanja-family');
 if(modes.includes(saved.mode))mode=saved.mode;if(modes.includes(initialMode))mode=initialMode;reverse=saved.reverse===true;
 if(Array.isArray(saved.order)){const byId=new Map(order.map(x=>[x.id,x])),restored=saved.order.map(id=>byId.get(id));if(restored.length===order.length&&restored.every(Boolean)&&new Set(restored).size===order.length)order=restored}
 pool=[...order];index=Math.max(0,pool.findIndex(x=>x.id===saved.itemId));
 const writePosition=()=>{if(filter!=='all'||query)return;try{storage.setItem(positionKey,JSON.stringify({itemId:pool[index]?.id||null,mode,reverse,order:order.map(x=>x.id)}))}catch{}};
 const store=(x,ok)=>{if(legacyRecord){legacyRecord.mark(x.id,ok?'mastered':'review');return legacyRecord.available}progress=record(progress,x.id,ok);try{storage.setItem(STORAGE_KEY,JSON.stringify(progress));return true}catch{return false}};
 const shell=el('section','','v2-study hu-vocab-room');shell.dataset.tone=tone;root.append(shell);
 const tabs=el('div','','hu-vocab-mode-tabs'),tools=el('details','','hu-vocab-settings'),settings=el('div','','hu-vocab-settings-grid'),heading=el('summary',tr('학습 설정','Cài đặt học tập')+' ⚙'),directions=el('div','','hu-vocab-directions'),stat=el('div','','hu-vocab-stat'),status=el('p','','hu-vocab-status'),meter=el('progress','','v22-progress'),meterLabel=el('p','','v22-progress-label'),body=el('div','','hu-vocab-body');
 meter.max=100;meter.setAttribute('aria-label','Tiến độ lượt luyện');status.setAttribute('role','status');
 tools.append(heading,settings);stat.append(status,meter,meterLabel);shell.append(tabs,directions,tools,stat,body);
 const names={list:['목록','Danh sách'],flash:['카드','Thẻ từ'],quiz:['퀴즈','Trắc nghiệm'],typing:['쓰기','Gõ từ'],'hanja-ko':['한자 → 한글','Chữ Hán → Hangul'],'hanja-vi':['한글 → 한자음','Hangul → Âm Hán Việt'],'hanja-family':['같은 한자','Nhóm cùng chữ Hán']};const modeName=()=>tr(...names[mode]);
 function matching(){return order.filter(x=>(filter==='all'||(filter==='wrong'?statusFor(x).wrong:statusFor(x).due<=Date.now()))&&[x.ko,x.vi,x.hanja,x.han_viet].some(v=>normalize(v).toLowerCase().includes(query.toLowerCase())))}
 function restart(){pool=matching();index=0;round=new Map();revealed.clear();flipped=false;graded=false;complete=false;finishedAt=null;feedback='';render()}
 function resetCard(){flipped=false;graded=false;feedback=''}
 function move(delta){index=Math.min(pool.length-1,Math.max(0,index+delta));resetCard();render();if(auto&&!reverse&&['flash','quiz'].includes(mode))speak(pool[index]?.ko)}
 function speak(text){if(text&&!speakKorean(text,rate))status.textContent=tr('한국어 음성을 사용할 수 없습니다.','Thiết bị chưa có giọng đọc tiếng Hàn.')}
 const chooseMode=m=>{if(m!==mode){mode=m;restart()}};
 for(const m of modes){const b=btn(modes.indexOf(m)<4?names[m][1]+' · '+names[m][0]:tr(...names[m]),()=>chooseMode(m));b.dataset.studyMode=m;tabs.append(b)}
 
 function renderDirections(){
  directions.replaceChildren();if(!['list','flash','quiz'].includes(mode))return;
  const choices=mode==='list'?[['ko','Hàn → Việt'],['vi','Việt → Hàn'],['both','Hiện cả hai']]:[['ko','Hàn → Việt'],['vi','Việt → Hàn']];
  for(const [key,title] of choices){const b=btn(title,()=>{if(mode==='list'){viewDirection=key;revealed.clear();render()}else if(reverse!==(key==='vi')){reverse=key==='vi';restart()}});b.setAttribute('aria-pressed',String(mode==='list'?key===viewDirection:(key==='vi')===reverse));directions.append(b)}
 }
 settings.append(btn(tr('섞기','Xáo trộn'),()=>{for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}restart()}),btn(tr('원래 순서','Thứ tự gốc'),()=>{order=[...lesson.items];restart()}));
 const rateBtn=btn('Tốc độ: 1x',()=>{rate=rate===1?.8:1;rateBtn.textContent='Tốc độ: '+rate+'x'});settings.append(rateBtn);
 const search=el('input');search.type='search';search.placeholder=tr('검색','Tìm trong bài');search.setAttribute('aria-label',search.placeholder);search.oninput=()=>{query=search.value;restart()};settings.append(search);
 const select=el('select');select.setAttribute('aria-label','Phạm vi ôn tập');for(const [v,k,t] of [['all','전체','Tất cả'],['wrong','오답','Từ chưa thuộc'],...(!legacyRecord?[['due','복습 예정','Đến hạn ôn tập']]:[])]){const o=el('option',tr(k,t));o.value=v;select.append(o)}select.onchange=()=>{filter=select.value;restart()};settings.append(select);
 const autoLabel=el('label',tr('자동 발음','Tự động phát âm'),'hu-vocab-auto');const check=el('input');check.type='checkbox';check.onchange=()=>{auto=check.checked};autoLabel.prepend(check);settings.append(autoLabel);
 function details(card,x,includeWord=true){for(const [k,v] of [['ko','vi'],['phrase_ko','phrase_vi'],['example_ko','example_vi']])if(x[k]&&(includeWord||k!=='ko')){const line=el('div','','v2-study-line');line.append(el('strong',x[k]),btn('🔊',()=>speak(x[k]),'hu-vocab-sound'),el('span',x[v]||''));card.append(line)}if(x.hanja)card.append(el('p',x.hanja+' · '+(x.han_viet||'')));if(x.pos)card.append(el('small',x.pos));if(x.alternatives&&!x.example_ko){card.append(el('p',Array.isArray(x.alternatives)?x.alternatives.join('; '):String(x.alternatives)))}if(x.source)card.append(el('small','Nguồn: '+x.source))}
 function grade(x,ok){if(round.has(x.id))return;round.set(x.id,ok);graded=true;const saved=store(x,ok);feedback=ok?tr('정답','Chính xác!'):tr('오답','Cần ôn lại');if(!saved)feedback+=' · Không lưu được tiến độ';if(round.size===pool.length)finishedAt=new Date();updateProgress()}
 function advance(){if(round.size===pool.length&&pool.length){complete=true;if(legacyRecord&&mode==='quiz')legacyRecord.finishQuiz(pool.map(x=>({question:{entry:{id:x.id},correct:true},selected:round.get(x.id)})));render();return}for(let step=1;step<=pool.length;step++){const j=(index+step)%pool.length;if(!round.has(pool[j].id)){index=j;resetCard();render();if(auto&&!reverse&&['flash','quiz'].includes(mode))speak(pool[index].ko);return}}}
 function updateProgress(){const remembered=lesson.items.filter(x=>statusFor(x).streak>0).length;const reviewed=lesson.items.filter(x=>statusFor(x).wrong).length;status.textContent=feedback||remembered+'/'+lesson.items.length+' từ đã nhớ · '+reviewed+' cần ôn';const practiced=mode==='list'?(viewDirection==='both'?pool.length:revealed.size):round.size;meter.value=Math.round(practiced/Math.max(1,pool.length)*100);meterLabel.textContent=(mode==='list'?'Đang mở ':'Đã luyện ')+practiced+'/'+pool.length+' từ'}
 function completion(){const ok=[...round.values()].filter(Boolean).length,wrap=el('section','','hu-vocab-completion');wrap.append(el('div','✓','hu-vocab-done'),el('h3','Hoàn thành luyện tập!'),el('p',identity),el('p',modeName()+(mode==='typing'?' · Việt → Hàn':mode==='flash'||mode==='quiz'?' · '+(reverse?'Việt → Hàn':'Hàn → Việt'):'')+(filter!=='all'?' · Ôn tập':'')),el('strong',pool.length+'/'+pool.length+' từ đã luyện'));const result=el('div','','hu-vocab-results');for(const [v,t] of [[ok,mode==='flash'?'Đã nhớ':'Đúng'],[pool.length-ok,mode==='flash'?'Chưa thuộc':'Sai']]){const cell=el('div');cell.append(el('strong',String(v)),el('small',t));result.append(cell)}const time=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'medium'}).format(finishedAt||new Date());wrap.append(result,el('p','Hoàn thành lúc: '+time+' (GMT+7)'),el('small','Chụp màn hình để báo cáo kết quả.'),btn('Ôn từ chưa thuộc',()=>{filter='wrong';select.value=filter;restart()}),btn('Luyện lại',restart));body.append(wrap);attachStudentName(wrap)}
 function list(){const controls=el('div','','hu-vocab-list-tools');controls.append(btn('Mở tất cả',()=>{revealed=new Set(pool.map(x=>x.id));render()}),btn('Ẩn tất cả',()=>{revealed.clear();if(viewDirection==='both')viewDirection='ko';render()}));body.append(controls);const rows=el('div','','hu-vocab-reveal-list');for(const x of pool){const row=el('article','','hu-vocab-reveal'),opened=viewDirection==='both'||revealed.has(x.id),toggle=btn('',()=>{if(viewDirection==='both'){viewDirection='ko';revealed=new Set(pool.map(y=>y.id))}if(revealed.has(x.id))revealed.delete(x.id);else revealed.add(x.id);render()},'hu-vocab-reveal-toggle');toggle.setAttribute('aria-expanded',String(opened));toggle.append(el('small',String(nums.get(x.id)).padStart(2,'0')),el('strong',viewDirection==='vi'?x.vi:x.ko),el('span',opened?'⌃':'⌄'));row.append(toggle);if(opened){const detail=el('div','','hu-vocab-reveal-detail');detail.append(el('strong',viewDirection==='vi'?x.ko:x.vi),btn('🔊',()=>speak(x.ko),'hu-vocab-sound'));details(detail,x,false);row.append(detail)}rows.append(row)}body.append(rows)}
 function render(){
  for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.studyMode===mode));
  renderDirections();body.replaceChildren();writePosition();updateProgress();
  if(!pool.length){body.append(el('p','Không có từ phù hợp.'));return}
  if(complete){completion();return}
  if(mode==='list'){list();return}
  index=Math.min(index,pool.length-1);const x=pool[index],card=el('article','','hu-vocab-practice '+(mode==='flash'?'v22-flashcard':''));body.append(card);
  card.append(el('small','Từ '+nums.get(x.id)+' · '+(index+1)+'/'+pool.length,'hu-vocab-position'));
  if(mode==='flash'){
   const nav=el('div','','v221-navigation'),face=btn(flipped?(reverse?x.ko:x.vi):(reverse?x.vi:x.ko),()=>{flipped=!flipped;render()},'v22-card-face'),prev=btn('❮',()=>move(-1),'v221-arrow'),next=btn('❯',()=>move(1),'v221-arrow');prev.disabled=index===0;next.disabled=index===pool.length-1;prev.setAttribute('aria-label','Thẻ trước');next.setAttribute('aria-label','Thẻ sau');face.setAttribute('aria-pressed',String(flipped));nav.append(prev,face,next);card.append(nav,el('small',flipped?'Chạm để ẩn đáp án':'Chạm để mở đáp án'));if(!flipped&&!reverse)card.append(btn('🔊',()=>speak(x.ko),'hu-vocab-sound'));
   if(flipped){details(card,x);const actions=el('div','','hu-vocab-actions'),again=btn('Chưa thuộc',()=>{grade(x,false);advance()}),known=btn('Đã nhớ',()=>{grade(x,true);advance()},'hu-vocab-primary');again.disabled=known.disabled=round.has(x.id);actions.append(again,known);card.append(actions);if(round.has(x.id))card.append(el('small','Thẻ này đã được đánh giá trong lượt học.'))}
   card.tabIndex=0;const refocus=()=>body.querySelector('.v22-flashcard')?.focus({preventScroll:true});card.onkeydown=e=>{if(e.target!==card)return;if(e.key==='ArrowLeft'&&!prev.disabled){e.preventDefault();move(-1);refocus()}if(e.key==='ArrowRight'&&!next.disabled){e.preventDefault();move(1);refocus()}if(e.code==='Space'){e.preventDefault();face.click();refocus()}};
   let touch=null,swiped=false;face.addEventListener('touchstart',e=>{touch=e.touches.length===1?[e.changedTouches[0].clientX,e.changedTouches[0].clientY]:null;swiped=false},{passive:true});face.addEventListener('touchcancel',()=>{touch=null},{passive:true});face.addEventListener('touchend',e=>{if(!touch)return;const dx=e.changedTouches[0].clientX-touch[0],dy=e.changedTouches[0].clientY-touch[1];touch=null;if(Math.abs(dx)>55&&Math.abs(dx)>1.5*Math.abs(dy)){swiped=true;if(e.cancelable)e.preventDefault();if(dx<0&&!next.disabled)move(1);if(dx>0&&!prev.disabled)move(-1)}},{passive:false});face.addEventListener('click',e=>{if(swiped){e.preventDefault();e.stopImmediatePropagation();swiped=false}},true);return
  }
  if(mode==='hanja-family'){card.append(el('h3',x.hanja||''));details(card,x);for(const y of relatedHanja(x,lesson.items))details(card,y);card.append(btn('Trước',()=>move(-1)),btn('Tiếp',()=>move(1)));return}
  const feedbackBox=el('div','','hu-vocab-answer'),next=btn('Câu tiếp theo',advance,'hu-vocab-primary');next.hidden=true;
  function showAnswer(ok){grade(x,ok);feedbackBox.append(el('strong',feedback),el('p',x.ko+' — '+x.vi));details(feedbackBox,x,false);next.textContent=round.size===pool.length?'Xem kết quả':'Câu tiếp theo';next.hidden=false}
  if(mode==='quiz'||mode.startsWith('hanja-')){const q=mode==='quiz'?quizOptions(x,distractorPool,reverse):hanjaQuiz(x,lesson.items,mode);card.append(el('h3',mode==='quiz'?(reverse?x.vi:x.ko):q.prompt));const answers=el('div','','hu-quiz-choices');for(const a of q.options){const b=btn(a,()=>{if(graded)return;for(const child of answers.children){child.disabled=true;if(child.textContent===q.answer)child.classList.add('hu-answer-correct');else if(child===b)child.classList.add('hu-answer-incorrect')}showAnswer(a===q.answer)});answers.append(b)}card.append(answers)}
  else{card.append(el('h3',x.vi));const input=el('input');input.lang='ko';input.placeholder='Nhập tiếng Hàn';input.autocomplete='off';input.setAttribute('aria-label','Nhập tiếng Hàn');const submit=btn('Kiểm tra',()=>{if(graded||!normalize(input.value))return;const value=normalize(input.value);const ok=distractorPool.some(y=>normalize(y.vi)===normalize(x.vi)&&normalize(y.ko)===value);input.disabled=submit.disabled=true;showAnswer(ok)},'hu-vocab-primary');input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click()};card.append(input,submit)}
  card.append(feedbackBox,next)
 }
 render();
}

import {hanjaQuiz, relatedHanja} from './hanja.js';
import {speakKorean} from './speech.js';
export const STORAGE_KEY='topik_v2_new_progress_1';
export const normalize=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ');
export function loadProgress(storage){try{return JSON.parse(storage.getItem(STORAGE_KEY)||'{}')||{}}catch{return {}}}
export function record(progress,id,correct,now=Date.now()){
 const old=progress[id]||{};const streak=correct?(old.streak||0)+1:0;
 return {...progress,[id]:{streak,wrong:!correct,attempts:(old.attempts||0)+1,due:now+(correct?[1,3,7,14,30][Math.min(streak-1,4)]*86400000:600000)}};
}
export function quizOptions(item,items,reverse=false,random=Math.random){
 const key=reverse?'ko':'vi', prompt=reverse?'vi':'ko';
 const answer=normalize(item[key]);const seen=new Set([answer]);const options=[];
 const candidates=items.filter(x=>normalize(x[prompt])!==normalize(item[prompt]));
 for(let i=candidates.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[candidates[i],candidates[j]]=[candidates[j],candidates[i]];}
 for(const x of candidates){const v=normalize(x[key]);if(v&&!seen.has(v)){seen.add(v);options.push(v);if(options.length===3)break;}}
 options.push(answer);for(let i=options.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}return {answer,options};
}
export function mountStudy(root,lesson,vi){
 const tr=(k,v)=>vi?v:k;const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n};
 const btn=(text,fn)=>{const b=el('button',text,'v2-study-button');b.type='button';b.onclick=fn;return b};
 let storage;try{storage=globalThis.localStorage}catch{} let progress=loadProgress(storage),mode='flash',reverse=false,index=0,flipped=false,filter='all',query='',rate=1,auto=false;
 const shell=el('section','','v2-study'),toolbar=el('div','','v2-study-controls'),status=el('p'),body=el('div');status.setAttribute('role','status');root.append(shell);const meter=el('progress','','v22-progress');
 meter.max=100;
 meter.setAttribute('aria-label',tr('학습 진도','Tiến độ học'));
 const meterLabel=el('p','','v22-progress-label');
 shell.append(toolbar,status,meter,meterLabel,body);
 const save=(item,correct)=>{progress=record(progress,item.id,correct);try{storage.setItem(STORAGE_KEY,JSON.stringify(progress));return true}catch{return false}};
 const speak=text=>{if(!speakKorean(text,rate))status.textContent=tr('한국어 음성을 사용할 수 없습니다.','Chưa có giọng Hàn trên thiết bị. Hãy thử lại hoặc cài giọng tiếng Hàn.');};
 const originalNumbers=new Map(lesson.items.map((x,i)=>[x.id,i+1]));
 let studyOrder=[...lesson.items];

 const positionKey='topik_v22_position_'+
   JSON.stringify(lesson.items.map(x=>x.id));

 let savedPosition={};
 try{
   savedPosition=JSON.parse(
     storage.getItem(positionKey)||'{}'
   )||{};
 }catch{}

 const allowedModes=['list','flash','quiz','typing'];
 if(allowedModes.includes(savedPosition.mode)){
   mode=savedPosition.mode;
 }
 reverse=savedPosition.reverse===true;

 if(Array.isArray(savedPosition.order)){
   const byId=new Map(lesson.items.map(x=>[x.id,x]));
   const restored=savedPosition.order.map(id=>byId.get(id));
   if(restored.length===lesson.items.length &&
      restored.every(Boolean) &&
      new Set(restored).size===lesson.items.length){
     studyOrder=restored;
   }
 }

 const restoredIndex=studyOrder.findIndex(
   x=>x.id===savedPosition.itemId
 );
 index=Math.max(0,restoredIndex);

 const savePosition=pool=>{
   try{
     storage.setItem(positionKey,JSON.stringify({
       itemId:pool[index]?.id||null,
       mode,reverse,
       order:studyOrder.map(x=>x.id)
     }));
   }catch{}
 };
 const items=()=>studyOrder.filter(x=>(filter==='all'||(filter==='wrong'?progress[x.id]?.wrong:progress[x.id]?.due<=Date.now()))&&[x.ko,x.vi,x.hanja,x.han_viet].some(v=>normalize(v).toLowerCase().includes(query.toLowerCase())));
 const reset=()=>{index=0;flipped=false;render()};
 const shuffle=()=>{
   studyOrder=[...lesson.items];
   for(let i=studyOrder.length-1;i>0;i--){
     const j=Math.floor(Math.random()*(i+1));
     [studyOrder[i],studyOrder[j]]=[studyOrder[j],studyOrder[i]];
   }
   reset();
 };
 toolbar.append(
   btn(tr('섞기','Xáo trộn'),shuffle),
   btn(tr('원래 순서','Thứ tự gốc'),()=>{
     studyOrder=[...lesson.items];reset();
   })
 );
 const details=(card,x)=>{for(const [k,v] of [['ko','vi'],['phrase_ko','phrase_vi'],['example_ko','example_vi']])if(x[k]){const line=el('div','','v2-study-line');line.append(el('strong',x[k]),btn('🔊',()=>speak(x[k])),el('span',x[v]||''));card.append(line)}if(x.hanja)card.append(el('p',`${x.hanja} · ${x.han_viet||''}`));if(x.pos)card.append(el('small',x.pos));};
 for(const [m,k,v] of [['list','목록','Danh sách'],['flash','카드','Flashcard'],['quiz','퀴즈','Quiz'],['typing','쓰기','Gõ từ']]){
   const b=btn(tr(k,v),()=>{mode=m;reset()});
   b.dataset.studyMode=m;
   toolbar.append(b);
 }
 if(lesson.items.some(x=>x.hanja&&x.han_viet)){for(const [m,k,v] of [['hanja-ko','한자 → 한글','Chữ Hán → Hangul'],['hanja-vi','한글 → 한자음','Hangul → Âm Hán Việt'],['hanja-family','같은 한자','Nhóm cùng chữ Hán']])toolbar.append(btn(tr(k,v),()=>{mode=m;reset()}));}
 toolbar.append(btn(tr('방향 전환','Đổi chiều Hàn–Việt'),()=>{reverse=!reverse;reset()}),btn(tr('속도 변경','Đổi tốc độ 1x / 0.8x'),()=>{rate=rate===1?.8:1;render()}));
 const search=el('input');search.type='search';search.placeholder=tr('검색','Tìm trong bài');search.setAttribute('aria-label',search.placeholder);search.oninput=()=>{query=search.value;reset()};toolbar.append(search);
 const select=el('select');select.setAttribute('aria-label',tr('복습 범위','Phạm vi ôn tập'));for(const [v,k,t] of [['all','전체','Tất cả'],['wrong','오답','Từ sai'],['due','복습 예정','Đến hạn SRS']]){const o=el('option',tr(k,t));o.value=v;select.append(o)}select.onchange=()=>{filter=select.value;reset()};toolbar.append(select);
 const autoLabel=el('label',tr('자동 발음','Tự động đọc'));const check=el('input');check.type='checkbox';check.onchange=()=>{auto=check.checked};autoLabel.prepend(check);toolbar.append(autoLabel);
 function render(){
 for(const b of toolbar.querySelectorAll('[data-study-mode]')){
   b.setAttribute('aria-pressed',String(b.dataset.studyMode===mode));
 }
 const pool=items();index=Math.min(index,Math.max(0,pool.length-1));body.replaceChildren();
 if(filter==='all'&&!query)savePosition(pool);
 const remembered=lesson.items.filter(
   x=>progress[x.id]?.streak>0
 ).length;
 const percent=Math.round(
   remembered/Math.max(1,lesson.items.length)*100
 );
 meter.value=percent;
 meterLabel.textContent=tr('학습 진도','Tiến độ học')+
   ': '+percent+'%';
 status.textContent=`${lesson.items.filter(x=>progress[x.id]?.streak>0).length}/${lesson.items.length} ${tr('학습','đã nhớ')} · ${pool.length} ${tr('개','từ')} · ${rate}x`;
 if(!pool.length){body.append(el('p',tr('어휘가 없습니다.','Không có từ phù hợp.')));return;}
 if(mode==='list'){const grid=el('div','','v2-library-grid');for(const x of pool){const card=el('article','','v2-library-card');card.append(el('small',`No. ${originalNumbers.get(x.id)}`));
 details(card,x);grid.append(card)}body.append(grid);return;}
 const x=pool[index],card=el('article','',mode==='flash'?'v2-library-card v22-flashcard':'v2-library-card');body.append(card);card.append(el('small',`No. ${originalNumbers.get(x.id)} · ${index+1}/${pool.length}`));
 const next=delta=>{index=(index+delta+pool.length)%pool.length;flipped=false;render();if(auto&&!reverse&&['flash','quiz'].includes(mode))speak(items()[index]?.ko)};
 const grade=correct=>{const persisted=save(x,correct);status.textContent=(correct?tr('정답','Chính xác'):tr('오답','Chưa đúng'))+(!persisted?tr(' · 저장 불가',' · Không lưu được tiến độ'):'');};
 if(mode==='flash'){card.append(el('small',reverse?'VI → KO':'KO → VI'));
 const face=btn(flipped?(reverse?x.ko:x.vi):(reverse?x.vi:x.ko),()=>{
   flipped=!flipped;render();
 });
 face.classList.add('v22-card-face');
 face.setAttribute('aria-label',face.textContent+' · '+tr('뒤집기','Lật thẻ'));
 card.append(face,el('small',tr('카드를 눌러 뒤집기','Chạm vào thẻ để lật')));if(flipped){details(card,x);card.append(btn(tr('알아요','Đã nhớ'),()=>{grade(true);next(1)}),btn(tr('다시 공부','Chưa nhớ'),()=>{grade(false);next(1)}));}else if(!reverse)card.append(btn('🔊',()=>speak(x.ko)));}
 else if(mode==='hanja-family'){card.append(el('h3',x.hanja||''));details(card,x);const related=relatedHanja(x,lesson.items);card.append(el('h4',tr('같은 한자 (이 과)','Cùng chữ Hán (trong bài)')));if(!related.length)card.append(el('p',tr('없음','Không có từ liên quan trong bài.')));for(const y of related)details(card,y);}
 else if(mode==='hanja-ko'||mode==='hanja-vi'){const q=hanjaQuiz(x,lesson.items,mode);card.append(el('h3',q.prompt));const answers=el('div','','v2-study-controls hu-quiz-choices');for(const a of q.options){answers.append(btn(a,()=>{for(const b of answers.children){b.disabled=true;if(b.textContent===q.answer)b.classList.add('hu-answer-correct');else if(b.textContent===a)b.classList.add('hu-answer-incorrect')}grade(a===q.answer);card.append(el('p',`${tr('정답','Đáp án')}: ${q.answer}`));details(card,x)}))}card.append(answers);}
 else if(mode==='quiz'){const q=quizOptions(x,lesson.items,reverse);card.append(el('h3',reverse?x.vi:x.ko));const answers=el('div','','v2-study-controls hu-quiz-choices');for(const a of q.options){const b=btn(a,()=>{for(const child of answers.children){child.disabled=true;if(child.textContent===q.answer)child.classList.add('hu-answer-correct');else if(child.textContent===a)child.classList.add('hu-answer-incorrect')}grade(a===q.answer);card.append(el('p',`${tr('정답','Đáp án')}: ${q.answer}`));details(card,x)});answers.append(b)}card.append(answers);}
 else{card.append(el('h3',x.vi));const input=el('input');input.lang='ko';input.autocomplete='off';input.setAttribute('aria-label',tr('한국어 입력','Nhập tiếng Hàn'));const submit=btn(tr('확인','Kiểm tra'),()=>{if(!normalize(input.value))return;grade(normalize(input.value)===normalize(x.ko));submit.disabled=true;input.disabled=true;details(card,x)});input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!submit.disabled)submit.click()};card.append(input,submit);}
 if(mode==='flash'){
   const prev=btn('❮',()=>next(-1));
   const forward=btn('❯',()=>next(1));

   prev.classList.add('v221-arrow','v221-prev');
   forward.classList.add('v221-arrow','v221-next');

   prev.setAttribute('aria-label',tr('이전 카드','Thẻ trước'));
   forward.setAttribute('aria-label',tr('다음 카드','Thẻ tiếp theo'));
   prev.title=tr('이전 카드','Thẻ trước');
   forward.title=tr('다음 카드','Thẻ tiếp theo');

   const face=card.querySelector('.v22-card-face');
   const navigation=el('div','','v221-navigation');

   face.before(navigation);
   navigation.append(prev,face,forward);

   card.tabIndex=0;

   card.onkeydown=e=>{
     if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
     if(e.target.closest('input,textarea,select'))return;

     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();
       next(e.key==='ArrowLeft'?-1:1);
       body.querySelector('.v22-flashcard')?.focus({
         preventScroll:true
       });
     }else if(e.code==='Space'&&e.target===card){
       e.preventDefault();
       face.click();
       body.querySelector('.v22-flashcard')?.focus({
         preventScroll:true
       });
     }
   };

   let touchX=0,touchY=0,swiped=false;

   face.addEventListener('touchstart',e=>{
     touchX=e.changedTouches[0].clientX;
     touchY=e.changedTouches[0].clientY;
     swiped=false;
   },{passive:true});

   face.addEventListener('touchend',e=>{
     const dx=e.changedTouches[0].clientX-touchX;
     const dy=e.changedTouches[0].clientY-touchY;

     if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5){
       swiped=true;
       if(e.cancelable)e.preventDefault();
       next(dx<0?1:-1);
     }
   },{passive:false});

   face.addEventListener('click',e=>{
     if(swiped){
       e.preventDefault();
       e.stopImmediatePropagation();
       swiped=false;
     }
   },true);

   card.append(el('small',tr(
     '← → 이동 · Space 뒤집기',
     '← → Chuyển thẻ · Space lật thẻ'
   ),'v221-keyboard-hint'));

 }else{
   card.append(
     btn(tr('이전','Trước'),()=>next(-1)),
     btn(tr('다음','Tiếp'),()=>next(1))
   );
 }
 }
 render();
}

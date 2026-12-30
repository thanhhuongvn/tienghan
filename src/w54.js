import './w54.css'
import {supabase} from './supabase-client.js'
import {getExamSession,activateExamCode,clearExamSession} from './exam-api.js'
import {attachStudentName} from './student-identity.js'

const app=document.getElementById('w54-app'),access=document.getElementById('w54-access'),workspace=document.getElementById('w54-workspace'),notice=document.getElementById('w54-notice'),toolbar=document.getElementById('w54-toolbar')
let admin=false,catalog=null,busy=false,epoch=0,current=null,selected=null,lessonMeta=[],groupFilter=null,coreView=null
const errors={INTERNAL_ONLY:'Nội dung đang được kiểm duyệt nội bộ.',ACCESS_REQUIRED:'Vui lòng nhập mã truy cập TOPIK.',INVALID_SESSION:'Phiên truy cập không còn hợp lệ. Vui lòng nhập lại mã.',RATE_LIMIT:'Bạn thao tác hơi nhanh. Vui lòng thử lại sau một phút.',DAILY_LIMIT:'Bạn đã mở tối đa số bài mới trong ngày. Hãy ôn lại bài đã mở hoặc tiếp tục vào ngày mai.',OPEN_LESSON_FIRST:'Vui lòng mở lại bài học.',NOT_AVAILABLE:'Nội dung chưa khả dụng.',RELEASE_NOT_APPROVED:'Cần mở khóa phát hành trước khi chuyển sang thành viên.'}
const icons={keywords:'<path d="M3 5h6a3 3 0 0 1 3 3v12a4 4 0 0 0-4-2H3zM21 5h-6a3 3 0 0 0-3 3v12a4 4 0 0 1 4-2h5z"/>',core:'<rect x="9" y="2" width="6" height="5" rx="1"/><path d="M12 7v5M5 12h14M5 12v4M19 12v4"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/>',outlines:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',chains:'<path d="M9 15 15 9M5 13l-2-2a4 4 0 0 1 6-6l2 2M13 19l2 2a4 4 0 0 0 6-6l-2-2"/>',paragraphs:'<path d="m4 16-1 5 5-1L21 7l-4-4zM14 6l4 4M3 21h18"/>',essays:'<path d="M13 2H5v20h14V8zM13 2v6h6M8 13h8M8 17h5"/>'}
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==''&&text!=null)n.textContent=String(text);return n}
const add=(host,...nodes)=>{host.append(...nodes);return host}
// Device-side Korean TTS. Never send lesson text to a separate TTS service.
const synth=typeof window!=='undefined'?window.speechSynthesis:null
let voiceChoice='',activeSpeech=null,voiceSettingsRefresh=null
const koreanVoices=()=>{try{return (synth?.getVoices()||[]).filter(v=>v.localService===true&&/^ko(?:[-_]|$)/i.test(v.lang))}catch{return []}}
const voiceKey=v=>v.voiceURI||v.name
function preferredVoice(voices){
 const chosen=voices.find(v=>voiceKey(v)===voiceChoice)
 if(chosen)return chosen
 const rank=v=> (/female|여성|여자|yuna|유나|heami|혜미|sunhi|선희|sora|소라|seoyeon|서연/i.test(v.name)?50:0)+(/ko[-_]kr/i.test(v.lang)?10:0)+(v.default?1:0)
 return [...voices].sort((a,b)=>rank(b)-rank(a))[0]
}
function cancelSpeech(){
 const old=activeSpeech
 activeSpeech=null
 if(old){try{synth?.cancel()}catch{}if(old.button){old.button.textContent='🔊';old.button.setAttribute('aria-pressed','false')}}
}
function speakKorean(text,b){
 if(busy)return
 if(activeSpeech?.button===b){cancelSpeech();return}
 cancelSpeech()
 if(!synth||typeof window.SpeechSynthesisUtterance!=='function'){message('Trình duyệt này chưa hỗ trợ giọng đọc tiếng Hàn.',true);return}
 const voice=preferredVoice(koreanVoices())
 if(!voice){message('Chưa có giọng tiếng Hàn cục bộ. Hãy cài/bật giọng tiếng Hàn (ko-KR) trong cài đặt giọng nói của thiết bị rồi thử lại.',true);return}
 if(!/[가-힣]/u.test(text))return
 message()
 const utterance=new window.SpeechSynthesisUtterance(text.replace(/\//g,', ').trim())
 utterance.lang='ko-KR';utterance.voice=voice;utterance.rate=.92;utterance.pitch=1;utterance.volume=1
 const token={button:b,utterance}
 activeSpeech=token;b.textContent='■';b.setAttribute('aria-pressed','true')
 const finish=()=>{if(activeSpeech!==token)return;activeSpeech=null;b.textContent='🔊';b.setAttribute('aria-pressed','false')}
 utterance.onend=finish
 utterance.onerror=e=>{if(activeSpeech!==token)return;finish();if(!['canceled','interrupted'].includes(e.error))message('Không phát được âm thanh. Hãy thử chọn giọng tiếng Hàn khác hoặc kiểm tra cài đặt âm thanh.',true)}
 try{synth.speak(utterance)}catch{finish();message('Không phát được giọng đọc. Vui lòng thử lại.',true)}
}
function audioButton(text){
 const b=el('button','w54-audio','🔊');b.type='button';b.title='Nghe tiếng Hàn / Dừng';b.setAttribute('aria-label','Nghe tiếng Hàn / Dừng');b.setAttribute('aria-pressed','false');b.onclick=()=>speakKorean(text,b);return b
}
function audible(cls,text,ko=''){
 const row=el('div','w54-audible '+cls)
 row.append(el('span','w54-audible-text',text))
 if(ko&&/[가-힣]/u.test(ko))row.append(audioButton(ko))
 return row
}
function voiceSettings(){
 const details=el('details','w54-voice'),summary=el('summary','','Giọng đọc tiếng Hàn'),select=el('select','chooser'),status=el('p','control-note')
 select.setAttribute('aria-label','Chọn giọng đọc tiếng Hàn trên thiết bị')
 details.append(summary,select,status)
 const refresh=()=>{const voices=koreanVoices();select.replaceChildren();if(!voices.length){const o=el('option','','Chưa có giọng tiếng Hàn cục bộ');o.value='';select.append(o);select.disabled=true;status.textContent='Cài/bật giọng tiếng Hàn (ko-KR) trên thiết bị. Không sử dụng giọng đọc trực tuyến.';return}
  select.disabled=false;const v=preferredVoice(voices);for(const x of voices){const o=el('option','',x.name+' · '+x.lang);o.value=voiceKey(x);o.selected=voiceKey(x)===voiceKey(v);select.append(o)}
  status.textContent='Ưu tiên giọng nữ nếu thiết bị có. Tốc độ 0,92×. Giọng đọc sử dụng ngay trên thiết bị.'}
 select.onchange=()=>{cancelSpeech();voiceChoice=select.value;refresh()}
 voiceSettingsRefresh=refresh;refresh();return details
}
if(synth?.addEventListener)synth.addEventListener('voiceschanged',()=>voiceSettingsRefresh?.())
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('pagehide',()=>{cancelSpeech();voiceSettingsRefresh=null})

function message(text='',err=false){notice.textContent=text;notice.classList.toggle('error',err)}
function lock(){cancelSpeech();voiceSettingsRefresh=null;epoch++;current=null;selected=null;lessonMeta=[];groupFilter=null;coreView=null;catalog=null;admin=false;app.replaceChildren();toolbar.replaceChildren();workspace.hidden=true;access.hidden=false}
async function rpc(action,args={}){const version=epoch;const {data,error}=await supabase.rpc('w54_v1',{p_action:action,p_token:getExamSession(),p_args:args});if(version!==epoch)throw Error('VIEW_CLOSED');if(error)throw Error(error.message);return data}
function run(fn){return async e=>{e?.preventDefault();if(busy)return;cancelSpeech();busy=true;message();try{await fn()}catch(err){if(err.message==='VIEW_CLOSED')return;if(['ACCESS_REQUIRED','INVALID_SESSION','SESSION_EXPIRED','CODE_REVOKED','INTERNAL_ONLY'].includes(err.message)){if(err.message!=='INTERNAL_ONLY')clearExamSession();lock()}message(errors[err.message]||'Không thể kết nối hoặc thực hiện thao tác. Vui lòng thử lại.',true)}finally{busy=false}}}
function button(txt,fn,cls='action'){const b=el('button',cls,txt);b.type='button';b.onclick=run(fn);return b}
function tabs(opts,value,fn){const row=el('div','controls');for(const [v,txt] of opts){const b=button(txt,()=>fn(v),'tab'+(v===value?' active':''));b.setAttribute('aria-pressed',String(v===value));row.append(b)}return row}
function section(title,desc,back,backLabel='Danh sách bài'){voiceSettingsRefresh=null;app.replaceChildren(button('← '+(back?backLabel:'Danh mục câu 54'),back||home,'back'));const h=el('div','section-head');add(h,el('h2','',title),el('p','',desc));app.append(h);const body=el('div');app.append(body);return body}
function icon(name){const n=el('div','module-icon');n.innerHTML='<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true">'+(icons[name]||icons.essays)+'</svg>';return n}
function showToolbar(){toolbar.replaceChildren();if(admin){const n=el('div','toolbar-row');n.append(button('Quản lý quyền W54',manage));toolbar.append(n)}}
async function connect(){current=null;selected=null;lessonMeta=[];groupFilter=null;coreView=null;let w=await rpc('whoami');admin=w.admin===true;if(!admin&&!getExamSession()){access.hidden=false;workspace.hidden=true;message(w.available?'Nhập mã TOPIK để bắt đầu.':'Nội dung đang được kiểm duyệt nội bộ.');return}catalog=await rpc('catalog');showToolbar();access.hidden=true;workspace.hidden=false;renderHome()}
async function home(){current=null;selected=null;lessonMeta=[];groupFilter=null;coreView=null;catalog=await rpc('catalog');renderHome();window.scrollTo(0,0)}
function renderHome(){voiceSettingsRefresh=null;app.replaceChildren();const grid=el('div','module-grid');for(const [idx,m] of catalog.modules.entries()){const b=el('button','module');b.type='button';const status=m.ready?(admin&&m.mode!=='members'?'Nội bộ':m.completed_count+' / '+m.lesson_count+' bài đã hoàn thành'):'Chưa có tài liệu';const badge=el('div','w54-module-top');add(badge,icon(m.id),el('span','w54-module-number',pad54(idx+1)));add(b,badge,el('h2','',m.title),el('small','',m.subtitle),el('span','go',status));b.disabled=!m.ready;b.onclick=run(()=>openModule(m));grid.append(b)}app.append(grid)}
async function openModule(m){current=null;selected=m;groupFilter=null;coreView=null;lessonMeta=await rpc('lessons',{module_id:m.id});renderLessons();window.scrollTo(0,0)}
function renderLessons(){if(['keywords','core','outlines','paragraphs'].includes(selected.id)){renderVisualCatalog();return}const body=section(selected.title,selected.subtitle);const filter=el('input','filter');filter.type='search';filter.placeholder='Tìm theo tên bài hoặc chủ đề';filter.setAttribute('aria-label','Tìm bài học');body.append(filter);const list=el('div');body.append(list);
 function rows(){list.replaceChildren();const query=filter.value.trim().toLocaleLowerCase('vi');let last=null,host=null;for(const l of lessonMeta){if(query&&!([l.group_title,l.title_ko,l.title_vi,l.level_label].join(' ').toLocaleLowerCase('vi').includes(query)))continue;if(last!==l.group_title){host=el('div','lesson-group');host.append(el('h3','',l.group_title));list.append(host);last=l.group_title}
 const b=el('button','lesson-button');b.type='button';const txt=el('span');const title=l.level_label||[l.title_ko,l.title_vi].filter(Boolean).filter((x,i)=>i===0||x!==l.title_ko).join(' · ');add(txt,el('strong','',title),el('small','',l.count+' '+(selected.id==='paragraphs'?'câu':selected.id==='outlines'?'ý':'cụm')));add(b,txt,el('span','lesson-status',l.completed?'✓ Hoàn thành':'Học →'));b.onclick=run(()=>openLesson(l.id));host.append(b)}
 if(!list.children.length)list.append(el('p','subtle','Không tìm thấy bài học.'))}
 filter.oninput=rows;rows();
}
function newLessonState(info,dir){
 return {info,dir,index:0,level:'all',kind:info.module_id==='keywords'?'map':'flash',para:'sentence',filterMissed:false,answers:new Map(),ratings:new Map(info.items.map(x=>[x.id,x.rating]).filter(x=>x[1])),drafts:new Map(),expanded:new Set([1,2,3,4]),mapLimit:defaultLimit(),mapExpanded:new Set(),allOpen:false,receipt:null}
}
async function openLesson(lid){const dir=selected.id==='paragraphs'||(selected.id==='keywords'&&String(lid).startsWith('KX'))?'vi':'both';const info=await rpc('lesson',{lesson_id:lid,direction:dir});current=newLessonState(info,dir);if(selected.id==='keywords')current.kind=info.items.some(i=>i.level)?'map':'flash';renderLesson();window.scrollTo(0,0)}
async function reloadDirection(dir){if(current.dir===dir)return;const info=await rpc('lesson',{lesson_id:current.info.id,direction:dir});current.info=info;current.dir=dir;current.answers.clear();current.allOpen=false;renderLesson()}
function directionTabs(){return tabs([['ko','Hàn → Việt'],['vi','Việt → Hàn'],['both','Song ngữ']],current.dir,reloadDirection)}
function prompt(item){return current.dir==='ko'?item.ko:current.dir==='vi'?item.vi:item.ko}
function shownAnswer(item){if(current.dir==='both')return item.vi;const x=current.answers.get(item.id);return x?(current.dir==='ko'?x.vi:x.ko):null}
async function reveal(item){if(current.answers.has(item.id))current.answers.delete(item.id);else{const rows=await rpc('reveal',{lesson_id:current.info.id,item_id:item.id});if(rows.length!==1)throw Error('NOT_AVAILABLE');current.answers.set(item.id,rows[0])}renderLesson()}
async function revealAll(){if(current.allOpen){current.answers.clear();current.allOpen=false}else{const rows=await rpc('reveal',{lesson_id:current.info.id});current.answers=new Map(rows.map(x=>[x.id,x]));current.allOpen=true}renderLesson()}
function renderLesson(){const info=current.info;const body=section(selected.title,info.group_title,backFromLesson,coreView&&selected.id==='core'?'Sơ đồ chủ đề':'Danh sách bài');const title=el('div','topic-title');add(title,el('strong','',[info.title_ko,info.title_vi].filter(Boolean).join(' · ')));if(info.level_label)title.append(el('div','subtle',info.level_label));body.append(title,voiceSettings());
 if(selected.id==='paragraphs'){
  const levels=lessonMeta.filter(l=>l.group_title===info.group_title);if(levels.length>1)body.append(tabs(levels.map(l=>[l.id,l.level_label]),info.id,openLesson))
 }
 if(selected.id==='keywords')renderKeywordStudy(body);else if(selected.id==='paragraphs')renderParagraph(body);else if(selected.id==='outlines')renderOutlineMap(body);else renderIdeas(body);
 completePanel(body)
}
function ratingsPanel(body,item,nav){if(current.dir!=='both'&&!current.answers.has(item.id))return;const r=el('div','checkrow');for(const [rating,label,cl] of [['known','Đã nhớ','known'],['missed','Chưa nhớ','missed']]){const b=button((current.ratings.get(item.id)===rating?'✓ ':'')+label,async()=>{await rpc('mark',{lesson_id:current.info.id,item_id:item.id,rating});current.ratings.set(item.id,rating);if(nav&&!current.filterMissed){const arr=cards();current.index=Math.min(current.index+1,arr.length-1)}renderLesson()},'action '+cl);r.append(b)}body.append(r)}
function cards(){return current.info.items.filter(i=>(current.level==='all'||i.level===current.level)&&(!current.filterMissed||current.ratings.get(i.id)==='missed'))}
function cardnav(panel,n){const r=el('div','navrow'),prev=button('← Trước',()=>{current.index--;renderLesson()},'navbtn'),next=button('Tiếp →',()=>{current.index++;renderLesson()},'navbtn');prev.disabled=current.index===0;next.disabled=current.index===n-1;add(r,prev,next);panel.append(r)}
function track(panel,n){const ct=el('div','flashhead');ct.append(el('span','counter',String(current.index+1)+' / '+n));const tr=el('div','track'),bar=el('div');bar.style.width=((current.index+1)*100/n)+'%';tr.append(bar);panel.append(ct,tr)}
function draft(panel,key,placeholder,rows){const ta=el('textarea','entry');ta.rows=rows;ta.placeholder=placeholder;ta.value=current.drafts.get(key)||'';ta.setAttribute('aria-label',placeholder);const count=el('p','subtle',ta.value.length+' ký tự');ta.oninput=()=>{current.drafts.set(key,ta.value);count.textContent=ta.value.length+' ký tự'};panel.append(ta,count)}
function renderCards(body){const s=current;if(s.info.items.some(i=>i.level))body.append(tabs([['basic','Cơ bản'],['advanced','Nâng cao'],['all','Tất cả']],s.level,v=>{s.level=v;s.index=0;s.filterMissed=false;renderLesson()}));body.append(directionTabs());const arr=cards();if(arr.length){s.index=Math.max(0,Math.min(s.index,arr.length-1));const item=arr[s.index],panel=el('div','panel'),face=el('div','face');track(panel,arr.length);face.append(audible('big',prompt(item),s.dir==='vi'?'':item.ko));if(s.dir==='both')face.append(el('div','vi',item.vi));panel.append(face);if(s.kind==='write'&&s.dir!=='both')draft(panel,item.id+':'+s.dir,s.dir==='vi'?'Gõ cụm tiếng Hàn…':'Gõ nghĩa tiếng Việt…',3);
 if(s.dir!=='both'){const a=shownAnswer(item);panel.append(button(a!==null?'Ẩn đáp án':'Hiện đáp án',()=>reveal(item),'action primary reveal'));if(a!==null)panel.append(audible('answer',a,s.dir==='vi'?a:''))}
 ratingsPanel(panel,item,true);cardnav(panel,arr.length);body.append(panel)}else body.append(el('div','panel','Không còn từ cần ôn trong lựa chọn này.'));
 const known=s.info.items.filter(i=>s.ratings.get(i.id)==='known').length,miss=s.info.items.filter(i=>s.ratings.get(i.id)==='missed').length;body.append(el('p','summary','Đã nhớ: '+known+' · Cần ôn: '+miss));const b=button(s.filterMissed?'Quay lại tất cả':'Ôn từ chưa nhớ',()=>{s.filterMissed=!s.filterMissed;s.index=0;if(s.filterMissed)s.level='all';renderLesson()});b.disabled=!s.filterMissed&&miss===0;body.append(b)}
function itemCard(i,n){const p=el('div','point');add(p,el('span','pointnum',String(n).padStart(2,'0')),audible(current.dir==='vi'?'vi':'ko',prompt(i),current.dir==='vi'?'':i.ko));if(current.dir==='both')p.append(el('div','vi',i.vi));else{const a=shownAnswer(i);p.append(button(a!==null?'Ẩn đáp án':'Hiện đáp án',()=>reveal(i)));if(a!==null)p.append(audible('answer',a,current.dir==='vi'?a:''))}return p}
function renderIdeas(body){const s=current;body.append(directionTabs());if(s.dir!=='both')body.append(button(s.allOpen?'Ẩn đáp án cả bài':'Hiện đáp án cả bài',revealAll));const groups=new Map();for(const i of s.info.items){const n=i.section_no||1;if(!groups.has(n))groups.set(n,{title:i.section_title||null,items:[]});groups.get(n).items.push(i)}
 for(const [n,g] of groups){if(g.title){const btn=button('',()=>{s.expanded.has(n)?s.expanded.delete(n):s.expanded.add(n);renderLesson()},'branch-head');add(btn,el('span','',g.title),el('span','',s.expanded.has(n)?'Thu gọn −':g.items.length+' ý +'));btn.setAttribute('aria-expanded',String(s.expanded.has(n)));body.append(btn)}if(!g.title||s.expanded.has(n)){const host=el('div','branch-body');g.items.forEach((i,j)=>host.append(itemCard(i,j+1)));body.append(host)}}
}
function renderParagraph(body){const s=current,panel=el('div','panel'),arr=s.info.items;s.index=Math.max(0,Math.min(s.index,arr.length-1));body.append(tabs([['sentence','Từng câu'],['whole','Cả đoạn']],s.para,v=>{s.para=v;renderLesson()}),directionTabs());const one=s.para==='sentence',item=arr[s.index],chosen=one?[item]:arr;if(one)track(panel,arr.length);const p=el('div',one?'face':'essay-source');for(const [n,i] of chosen.entries()){const pair=el('div','w54-paragraph-pair');pair.append(audible(one?'big':s.dir==='vi'?'vi':'ko',(one?'':(n+1)+'. ')+prompt(i),s.dir==='vi'?'':i.ko));if(s.dir==='both')pair.append(el('div','vi',i.vi));p.append(pair)}if(!one&&s.dir!=='vi'){const row=el('div','w54-audible w54-fullread');row.append(el('span','w54-audible-text','Nghe cả đoạn'),audioButton(chosen.map(i=>i.ko).join(' ')));p.append(row)}panel.append(p);
 if(s.dir!=='both'){draft(panel,(one?item.id:'whole')+':'+s.dir,s.dir==='vi'?'Viết tiếng Hàn của bạn…':'Nhập bản dịch tiếng Việt…',one?3:7);const yes=one?s.answers.has(item.id):chosen.every(i=>s.answers.has(i.id));panel.append(button(yes?'Ẩn đáp án':'Xem bài tham khảo',one?()=>reveal(item):async()=>{if(yes){s.answers.clear();s.allOpen=false;renderLesson()}else await revealAll()},'action primary reveal'));if(yes){const answer=el('div','answer');if(s.dir==='vi'){for(const i of chosen)answer.append(audible('w54-answer-line',shownAnswer(i),shownAnswer(i)));if(!one){const row=el('div','w54-audible w54-fullread');row.append(el('span','w54-audible-text','Nghe cả đoạn'),audioButton(chosen.map(i=>shownAnswer(i)).join(' ')));answer.append(row)}}else answer.textContent=chosen.map(i=>shownAnswer(i)).join(' ');panel.append(answer)}}
 if(one)cardnav(panel,arr.length);body.append(panel,el('div','notice','Đáp án tham khảo. Các cách diễn đạt khác đúng ngữ pháp và phù hợp ngữ cảnh vẫn có thể được chấp nhận.'))}
function completePanel(body){const s=current,host=el('div','completion');const b=button(s.info.completed?'Đã hoàn thành · Xác nhận lại':'Xác nhận hoàn thành bài',async()=>{const r=await rpc('complete',{lesson_id:s.info.id});s.info.completed=r.completed;s.receipt=r.completed_at;const meta=lessonMeta.find(l=>l.id===s.info.id);if(meta)meta.completed=r.completed;renderLesson()},'action primary');host.append(b,el('div','control-note','Tự xác nhận sau khi hoàn thành bài học.'));if(s.receipt){const r=el('div','receipt');add(r,el('small','','HUONGIU · TOPIK II 쓰기 54'),el('h2','','ĐÃ HOÀN THÀNH BÀI'),el('strong','',s.info.title_vi||s.info.title_ko),el('p','',new Date(s.receipt).toLocaleString('vi-VN')),el('p','','Chụp màn hình nếu cần báo cáo.'));host.append(r);attachStudentName(r)}body.append(host)}
async function manage(){current=null;coreView=null;groupFilter=null;catalog=await rpc('catalog');if(!catalog.admin)throw Error('ADMIN_REQUIRED');const body=section('Quản lý quyền · W54',catalog.publish_allowed?'Đã mở khóa phát hành.':'Đang khóa phát hành. Chỉ nội bộ xem trước.');const panel=el('div','panel');for(const m of [{id:null,title:'Toàn bộ câu 54',mode:catalog.mode,ready:true},...catalog.modules]){const r=el('div','admin-row'),select=el('select');for(const [v,label] of [['internal','Nội bộ'],['disabled','Tắt'],['members','Thành viên']]){const o=el('option','',label);o.value=v;o.selected=v===m.mode;o.disabled=v==='members'&&!catalog.publish_allowed;select.append(o)}select.disabled=!m.ready;const b=button('Lưu',async()=>{await rpc('admin_mode',{...(m.id?{module_id:m.id}:{}),mode:select.value});await manage();message('Đã lưu quyền truy cập.')});b.disabled=!m.ready;add(r,el('span','',m.title),select,b);panel.append(r)}body.append(panel,el('p','subtle','Giới hạn '+catalog.daily_limit+' bài mới/ngày/mã. Không mở công khai trong phiên bản này.'))}

// HUONGIU V9 — use authenticated RPC metadata and lesson data only.
// No private vocabulary, answer keys, or lesson content is embedded in this bundle.
const pad54=n=>String(n).padStart(2,'0')
function defaultLimit(){return window.matchMedia?.('(max-width:760px)').matches?3:5}
const groupsFor=(lessons)=>{const map=new Map();for(const l of lessons){const k=l.group_title||'';if(!map.has(k))map.set(k,[]);map.get(k).push(l)}return [...map].map(([name,lessons],i)=>({name,lessons,num:i+1}))}
function groupLabels(s){const clean=String(s||'').replace(/^\s*(?:\d+\s*[·.：:-]|Chủ đề\s*\d+\s*:)/i,'').trim();const split=clean.split(/\s+—\s+/);return split.length>1?{ko:split[0],vi:split.slice(1).join(' — ')}:{ko:'',vi:clean}}
function branchLabels(s){const m=String(s||'').match(/^(.*?)\s*\(([^()]*)\)\s*$/);return m?{ko:m[1].trim(),vi:m[2].trim()}:{ko:'',vi:String(s||'')}}
function lessonTitle(l){return [l.title_ko,l.title_vi].filter(Boolean).join(' · ')}
function listNo(l){return pad54(lessonMeta.findIndex(x=>x.id===l.id)+1)}
function matches(q,fields){return fields.join(' ').toLocaleLowerCase('vi').includes(q)}
function catalogTile(grid,{num,ko='',vi='',meta='',done='',click,action='Học →'}){
 const card=button('',click,'w54-catalog-card'),top=el('div','w54-catalog-top'),title=el('div','w54-catalog-title'),foot=el('div','w54-catalog-foot')
 add(top,el('span','w54-catalog-num',num),el('span','w54-catalog-count',meta));if(ko)title.append(el('strong','w54-catalog-ko',ko));if(vi)title.append(el('span','w54-catalog-vi',vi));add(foot,el('span','',done),el('strong','',action));add(card,top,title,foot);grid.append(card)
}
function renderVisualCatalog(){
 const mod=selected.id,groups=groupsFor(lessonMeta),group=groups.find(x=>x.name===groupFilter)
 const body=section(group?groupLabels(group.name).vi:selected.title,group?selected.title:selected.subtitle,group?()=>{groupFilter=null;renderLessons();window.scrollTo(0,0)}:null,mod==='outlines'?'Nhóm chủ đề':'Chủ đề')
 const filter=el('input','filter');filter.type='search';filter.placeholder='Tìm số bài, từ khóa hoặc chủ đề';filter.setAttribute('aria-label','Tìm bài học');body.append(filter)
 const host=el('div','w54-catalog-grid');if(mod==='core')body.append(el('p','control-note','Mỗi chủ đề gồm 4 bài gốc. Mở sơ đồ sẽ mở 4 nhánh theo giới hạn truy cập hiện tại.'));body.append(host)
 function draw(){
  host.replaceChildren();const q=filter.value.trim().toLocaleLowerCase('vi')
  if(mod==='core'||((mod==='outlines'||mod==='paragraphs')&&!group)){
   for(const g of groups){if(q&&!matches(q,[pad54(g.num),g.name,...g.lessons.map(lessonTitle)]))continue
    const title=groupLabels(g.name),count=g.lessons.reduce((n,l)=>n+Number(l.count||0),0),done=g.lessons.filter(l=>l.completed).length
    catalogTile(host,{num:pad54(g.num),...title,meta:mod==='core'?g.lessons.length+' nhánh · '+count+' cụm':g.lessons.length+' bài',done:done+' / '+g.lessons.length+' hoàn thành',action:mod==='core'?'Học sơ đồ →':'Chọn bài →',click:mod==='core'?()=>openCoreTopic(g):()=>{groupFilter=g.name;renderLessons();window.scrollTo(0,0)}})
   }
  }else{
   const list=group?group.lessons:lessonMeta
   for(const l of list){const no=listNo(l);if(q&&!matches(q,[no,l.group_title,l.title_ko,l.title_vi,l.level_label]))continue
    catalogTile(host,{num:no,ko:l.title_ko,vi:l.level_label||l.title_vi||l.group_title,meta:l.count+' '+(mod==='paragraphs'?'câu':mod==='outlines'?'ý':'cụm'),done:l.completed?'✓ Hoàn thành':'Chưa hoàn thành',click:()=>openLesson(l.id)})
   }
  }
  if(!host.children.length)host.append(el('p','subtle','Không tìm thấy bài học.'))
 }
 filter.oninput=draw;draw()
}
async function backFromLesson(){
 const old=current;current=null
 if(coreView&&selected?.id==='core'){
  // A detailed view may have switched learning direction independently.
  // Reload only this branch if it is now inconsistent with the overview.
  if(old&&old.dir!==coreView.dir){try{coreView.states.set(old.info.id,await coreStateForDirection(coreView,old,coreView.dir))}catch(err){coreView.states.delete(old.info.id);throw err}finally{if(coreView)renderCoreView()}}
  else renderCoreView()
 }else{lessonMeta=await rpc('lessons',{module_id:selected.id});renderLessons()}
 window.scrollTo(0,0)
}
function keepMap(render){const y=window.scrollY||0;render();window.scrollTo(0,y)}
async function loadCoreBranch(id){
 const view=coreView;if(!view)return
 const info=await rpc('lesson',{lesson_id:id,direction:view.dir})
 if(coreView!==view)return
 if(view.dir==='both')view.bilingual.set(id,info)
 view.states.set(id,newLessonState(info,view.dir))
}
async function coreStateForDirection(view,old,dir){
 // The overview initially opens bilingual lessons. Reuse only content already
 // obtained by that active view; never request unopened lessons in the background.
 // Single-language modes get a masked object, and revealing a term still uses RPC.
 let authorized=view.bilingual.get(old.info.id)
 if(!authorized){authorized=await rpc('lesson',{lesson_id:old.info.id,direction:dir});if(dir==='both')view.bilingual.set(old.info.id,authorized)}
 const info={...authorized,completed:old.info.completed,items:authorized.items.map(item=>{const x={...item};if(dir==='ko')delete x.vi;if(dir==='vi')delete x.ko;return x})}
 const next=newLessonState(info,dir);next.ratings=new Map(old.ratings);next.drafts=old.drafts;next.receipt=old.receipt;return next
}
async function openCoreTopic(group){
 current=null;coreView={group,dir:'both',states:new Map(),bilingual:new Map(),mapLimit:defaultLimit(),mapExpanded:new Set()}
 renderCoreView();window.scrollTo(0,0)
 // These four branches are four existing lessons. The topic card clearly names
 // their count; open sequentially so the existing daily/rate limits still apply.
 try{for(const meta of group.lessons)await loadCoreBranch(meta.id)}
 finally{if(coreView)renderCoreView()}
}
async function changeCoreDirection(dir){
 const v=coreView;if(v.dir===dir)return
 const next=new Map()
 for(const [id,old] of v.states)next.set(id,await coreStateForDirection(v,old,dir))
 if(coreView!==v)return
 v.dir=dir;v.states=next;keepMap(renderCoreView)
}
async function openCoreDetail(id){
 if(!coreView.states.has(id))await loadCoreBranch(id)
 if(!coreView)return
 current=coreView.states.get(id);renderLesson();window.scrollTo(0,0)
}
function renderCoreView(){
 const v=coreView;if(!v)return
 current=null
 const body=section(selected.title,v.group.name,()=>{coreView=null;renderLessons();window.scrollTo(0,0)},'Chủ đề')
 const branches=v.group.lessons.map(meta=>{const st=v.states.get(meta.id);return {key:meta.id,...branchLabels(meta.title_vi||meta.title_ko),count:Number(meta.count),state:st,items:st?.info.items||[],open:async()=>{try{await loadCoreBranch(meta.id)}finally{if(coreView)renderCoreView()}},details:()=>openCoreDetail(meta.id),completed:st?.info.completed||meta.completed}})
 body.append(voiceSettings())
 renderStudyMap(body,{title:groupLabels(v.group.name),ordinal:pad54(v.group.num),model:v,branches,unit:'cụm',changeDir:changeCoreDirection,render:renderCoreView})
 const missing=v.group.lessons.filter(m=>!v.states.has(m.id))
 if(missing.length)body.append(button('Mở các nhánh còn lại ('+missing.length+')',async()=>{try{for(const m of missing)await loadCoreBranch(m.id)}finally{if(coreView)renderCoreView()}},'action'),el('p','control-note','Mỗi nhánh là một bài học gốc, theo giới hạn truy cập hiện tại.'))
}
function renderOutlineMap(body){
 const st=current,groups=new Map()
 for(const item of st.info.items){const n=item.section_no||1;if(!groups.has(n))groups.set(n,{key:'s'+n,...branchLabels(item.section_title),state:st,items:[]});groups.get(n).items.push(item)}
 const branches=[...groups.values()].map(b=>({...b,count:b.items.length}))
 if(branches.length<2||branches.length>4){renderIdeas(body);return}
 renderStudyMap(body,{title:{ko:st.info.title_ko,vi:st.info.title_vi},ordinal:listNo(st.info),model:st,branches,unit:'ý',changeDir:reloadDirection,render:renderLesson})
}
function renderKeywordStudy(body){
 const st=current,hasLevels=st.info.items.some(i=>i.level==='basic'||i.level==='advanced')
 const modes=hasLevels?[['map','Sơ đồ tư duy'],['flash','Flashcard'],['write','Luyện viết']]:[['flash','Flashcard'],['write','Luyện viết']]
 if(!hasLevels&&st.kind==='map')st.kind='flash'
 body.append(tabs(modes,st.kind,v=>{st.kind=v;st.index=0;st.filterMissed=false;renderLesson()}))
 if(st.kind!=='map'){renderCards(body);return}
 const levels=[['basic','기본 표현','Cụm cơ bản'],['advanced','고급 표현','Cụm nâng cao']]
 const branches=levels.map(([key,ko,vi])=>({key,ko,vi,state:st,items:st.info.items.filter(i=>i.level===key)})).map(b=>({...b,count:b.items.length}))
 if(branches.reduce((n,b)=>n+b.count,0)!==st.info.items.length){st.kind='flash';renderCards(body);return}
 renderStudyMap(body,{title:{ko:st.info.title_ko,vi:st.info.title_vi},ordinal:listNo(st.info),model:st,branches,unit:'cụm',changeDir:reloadDirection,render:renderLesson})
}
function renderStudyMap(body,{title,ordinal,model,branches,unit,changeDir,render}){
 const panel=el('section','w54-map-panel'),head=el('div','w54-map-head')
 add(head,el('h3','','Sơ đồ tư duy'),tabs([['ko','Hàn → Việt'],['vi','Việt → Hàn'],['both','Song ngữ']],model.dir,changeDir));panel.append(head)
 const tools=el('div','w54-map-tools'),switches=el('div','controls w54-map-limits')
 for(const [n,label] of [[3,'3 '+unit],[5,'5 '+unit],[Infinity,'Tất cả']]){const b=button(label,()=>{model.mapLimit=n;model.mapExpanded.clear();keepMap(render)},'tab'+(n===model.mapLimit?' active':''));b.setAttribute('aria-pressed',String(n===model.mapLimit));switches.append(b)}
 add(tools,switches,el('span','subtle',model.dir==='both'?'Hàn – Việt trên từng nhánh':'Tự nhớ trước, mở đáp án sau'));panel.append(tools)
 const board=el('div','w54-map-board'+(branches.length===2?' two':branches.length!==4?' flexible':''))
 const center=el('div','w54-map-center');add(center,el('strong','w54-map-brand','HUONGIU'),el('span','w54-topic-no',ordinal));if(title.ko)center.append(el('strong','w54-center-ko',title.ko));if(title.vi)center.append(el('span','w54-center-vi',title.vi));center.append(el('small','',branches.length+' nhánh · '+branches.reduce((n,b)=>n+b.count,0)+' '+unit));board.append(center)
 let offset=0
 for(const [idx,branch] of branches.entries()){
  const card=el('article','w54-map-node w54-map-color-'+idx),heading=el('header','w54-map-node-head'),labels=el('div','w54-map-label')
  if(branch.ko)labels.append(el('strong','',branch.ko));if(branch.vi)labels.append(el('span','',branch.vi));if(!branch.ko&&!branch.vi)labels.append(el('strong','','Nhánh '+pad54(idx+1)))
  add(heading,el('span','w54-map-no',pad54(idx+1)),labels);card.append(heading)
  const words=el('div','w54-map-words'),st=branch.state
  const visible=branch.items.slice(0,model.mapExpanded.has(branch.key)||model.mapLimit===Infinity?branch.items.length:model.mapLimit)
  if(!st){words.append(el('p','subtle','Nhánh chưa mở.'));if(branch.open)words.append(button('Mở nhánh',branch.open,'action primary'))}
  else for(const [j,item] of visible.entries())words.append(mapWord(st,item,offset+j+1,render))
  card.append(words)
  const foot=el('div','w54-map-foot'),stat=el('span','w54-map-count',visible.length+'/'+branch.count+' '+unit+(branch.completed?' · ✓':''))
  foot.append(stat)
  if(st&&(visible.length<branch.items.length||model.mapExpanded.has(branch.key))){foot.append(button(model.mapExpanded.has(branch.key)?'Thu gọn':'Xem đủ',()=>{model.mapExpanded.has(branch.key)?model.mapExpanded.delete(branch.key):model.mapExpanded.add(branch.key);keepMap(render)},'w54-map-link'))}
  if(st&&branch.details)foot.append(button('Học chi tiết →',branch.details,'w54-map-link'))
  card.append(foot);board.append(card);offset+=branch.count
 }
 panel.append(board);body.append(panel)
}
function mapWord(st,item,n,render){
 const row=el('div','w54-map-word'),copy=el('div','w54-map-word-copy'),controls=el('div','w54-map-word-actions')
 const revealed=st.answers.get(item.id),showKo=st.dir!=='vi'||!!revealed,showVi=st.dir!=='ko'||!!revealed,ko=st.dir==='vi'?revealed?.ko:item.ko,vi=st.dir==='ko'?revealed?.vi:item.vi
 if(showKo&&ko)copy.append(el('div','w54-map-ko',ko))
 if(showVi&&vi)copy.append(el('div','w54-map-vi',vi))
 if(showKo&&ko)controls.append(audioButton(ko))
 if(st.dir!=='both'){
  const b=button(revealed?'Ẩn':'Hiện',async()=>{if(revealed)st.answers.delete(item.id);else{const rows=await rpc('reveal',{lesson_id:st.info.id,item_id:item.id});if(rows.length!==1)throw Error('NOT_AVAILABLE');st.answers.set(item.id,rows[0])}keepMap(render)},'w54-map-reveal');b.setAttribute('aria-expanded',String(!!revealed));controls.append(b)
 }
 if(st.dir==='both'||revealed){
  for(const [rating,label,txt] of [['known','Đã nhớ','✓'],['missed','Cần ôn lại','↺']]){
   const active=st.ratings.get(item.id)===rating;const b=button(txt,async()=>{await rpc('mark',{lesson_id:st.info.id,item_id:item.id,rating});st.ratings.set(item.id,rating);keepMap(render)},'w54-map-mark'+(active?' '+rating:''))
   b.title=label;b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(active));controls.append(b)
  }
 }
 add(row,el('span','w54-word-no',pad54(n)),copy,controls);return row
}

document.getElementById('w54-connect').onclick=run(connect)
document.getElementById('w54-codeform').onsubmit=run(async()=>{const code=document.getElementById('w54-code');await activateExamCode(code.value);code.value='';await connect()})
supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){lock();message('Đã đăng xuất.')}})
run(connect)()

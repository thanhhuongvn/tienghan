import {ensureExamMember} from './exam-api.js'
import { attachStudentName } from './student-identity.js'
import {openFoundation,closeFoundation} from './w51-foundation.js'
import './writing.css'
import './huongiu-ui.css'
import {supabase} from './supabase-client.js'
import {getExamSession,activateExamCode} from './exam-api.js'
function report(host,title,total,records,flash=false){
 let box=host.querySelector('.completion-report');
 if(!total||records.size!==total){if(box)box.remove();return}
 if(box)return;
 box=document.createElement('section');box.className='completion-report';
 for(const [tag,t] of [['small','HUONGIU · TOPIK II 쓰기 51'],['h2','ĐÃ HOÀN THÀNH BÀI · 학습 완료'],['h3',title],['h2',`${records.size}/${total}`],['p',new Date().toLocaleString('vi-VN')],['p','오늘도 수고하셨습니다!'],['small','Chụp màn hình nếu cần báo cáo.']]){const n=document.createElement(tag);n.textContent=t;box.append(n)}
 host.append(box);attachStudentName(box);
}

const $=id=>document.getElementById(id)
const names=['Flashcard collocation','Trắc nghiệm tiểu từ','Bẫy điểm dừng','Flashcard mẫu câu','Nhận diện tín hiệu','Phân biệt ngữ pháp','Mục đích người viết','Thành phần câu','Mẹo tìm từ vựng','Mẹo tìm ngữ pháp','Từ vựng + ngữ pháp','Gõ đáp án ngắn','Sửa lỗi sai','Viết theo chủ đề','Đề hoàn chỉnh']
let records=new Map();
let items=[],index=0,current=null,admin=false,type=1,busy=false
const direction=()=>$('reverse').checked?'reverse':'forward'
async function rpc(action,args={}){await ensureExamMember();const {data,error}=await supabase.rpc('writing_v1',{p_action:action,p_token:getExamSession(),p_args:args});if(error)throw Error(error.message);return data}
function msg(s){$('message').textContent=s}
function run(fn){return async e=>{e?.preventDefault();if(busy)return;busy=true;try{await fn(e)}catch(err){msg(({DEVICE_LIMIT:'Mã đã đủ 3 thiết bị. Liên hệ giáo viên để đặt lại.',DEVICE_MISMATCH:'Vui lòng nhập lại mã.',INTERNAL_ONLY:'Nội dung đang kiểm duyệt nội bộ.',ANSWER_REQUIRED:'Vui lòng điền đủ đáp án.',RATE_LIMIT:'Vui lòng thử lại sau một phút.',ACCESS_REQUIRED:'Vui lòng nhập mã truy cập.',NETWORK_ERROR:'Không kết nối được. Vui lòng thử lại.'})[err.message]||err.message)}finally{busy=false}}}
function button(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=run(fn);return b}
async function catalog(){
 const modules=$('modules');
 // Render navigation even if the legacy W51 catalog is temporarily unavailable.
 const make=(number,title,mode)=>{
  const x=document.createElement(number===52||number===54?'a':'button');
  x.className='writing-module';x.dataset.number=String(number);
  x.textContent=`${number} · ${title}`;
  if(number===52){x.href='/w52.html';}
  else if(number===54){x.href='/w54.html';}
  else {x.type='button';if(number===51)x.onclick=()=>home();else x.disabled=true;}
  return x;
 };
 let w54Available=false,currentRows=[];
 const render=rows=>{currentRows=rows;const visible=rows.filter(m=>Number(m.question_number)!==54);if(w54Available)visible.push({question_number:54,title_ko:'HUONGIU 쓰기 54 MASTER'});visible.sort((a,b)=>Number(a.question_number)-Number(b.question_number));modules.replaceChildren(...visible.map(m=>make(Number(m.question_number),m.title_ko,m.access_mode)));};
 const fallback=[{question_number:51,title_ko:'실용문 완성'},{question_number:52,title_ko:'설명문 완성'}];
 render(fallback);
 void supabase.rpc('w54_v1',{p_action:'whoami',p_token:getExamSession(),p_args:{}}).then(({data,error})=>{if(!error&&(data?.admin||data?.available)){w54Available=true;render(currentRows)}}).catch(()=>{});
 const data=await rpc('catalog');
 if(Array.isArray(data)){
  const rows=data.filter(m=>Number(m.question_number)!==52);
  if(!rows.some(m=>Number(m.question_number)===51))rows.push(fallback[0]);
  rows.push(fallback[1]);rows.sort((a,b)=>Number(a.question_number)-Number(b.question_number));render(rows);
 }
 // Access to W52 is enforced by its existing server-side RPC, not by this link.
}
async function progress(){if(admin)return;const p=await rpc('progress');$('progress').textContent=`Đã luyện ${p.length} hoạt động · ${p.filter(x=>x.state.status==='correct').length} đúng`;return p}
async function load(t,wrong=false){type=t;records.clear();$('practice').querySelector('.completion-report')?.remove();items=await rpc('list',{type:t});if(wrong){const p=await progress()||[];const ids=new Set(p.filter(x=>x.state.status!=='correct').map(x=>x.id));items=items.filter(x=>ids.has(x.id))}index=0;if(!items.length){$('practice').hidden=true;msg('Không có bài khả dụng.');return}await show();await progress()}
async function show(){current=await rpc('question',{id:items[index].id,direction:direction()});$('practice').hidden=$('legacy-tools').hidden;$('position').textContent=`${names[type-1]} · ${index+1}/${items.length}${admin?' · '+({editorial_draft:'Bản nháp',needs_review:'Cần duyệt',approved:'Đã duyệt',published:'Đã phát hành',archived:'Lưu trữ'}[current.status]||current.status):''}`;$('prompt').textContent=current.prompt;$('practice').dataset.mode=current.mode;$('prev').disabled=index===0;$('next').disabled=index===items.length-1;$('reverse').parentElement.hidden=current.mode!=='flashcard';$('bar').style.width=`${(index+1)/items.length*100}%`; $('prompt').onclick=current.mode==='flashcard'?run(()=>!$('submit').disabled&&submit()):null;$('result').replaceChildren();$('fields').replaceChildren();$('ratings').hidden=true;$('review').hidden=!admin;$('submit').disabled=false;$('submit').textContent=current.mode==='flashcard'?'Lật thẻ':'Kiểm tra';if(current.hint){const p=document.createElement('p');p.textContent=current.hint;$('fields').append(p)}if(current.mode==='choice'){for(const option of current.options){const l=document.createElement('label');const i=document.createElement('input');i.type='radio';i.name='A';i.value=option;i.required=true;l.append(i,document.createTextNode(option));$('fields').append(l)}}else if(current.mode!=='flashcard'){for(const key of current.mode==='two_blank'?['A','B']:['A']){const i=document.createElement('textarea');i.name=key;i.placeholder=key==='A'?'Đáp án ㄱ':'Đáp án ㄴ';i.maxLength=1000;i.required=true;$('fields').append(i)}}}
async function submit(rating){if(!current)return;const response=Object.fromEntries(new FormData($('answer')));if(rating)response.rating=rating;const result=await rpc('submit',{id:current.id,direction:direction(),response});$('result').replaceChildren();$('result').dataset.status=result.status;for(const slot of result.slots){const p=document.createElement('p');p.textContent=`${slot.label}: ${({correct:'Đúng',incorrect:'Chưa đúng',needs_review:'Cần giáo viên xem xét',unanswered:'Chưa trả lời',revealed:'Đáp án'})[slot.status]} · ${slot.answers.join(' / ')} · ${slot.explanation||''}`;$('result').append(p)}if(current.mode==='flashcard'?result.slots.length>0&&result.slots.every(s=>s.status!=='unanswered'):result.slots.length>0&&result.slots.every(s=>s.status!=='unanswered')){if(!records.has(current.id))records.set(current.id,current.mode==='flashcard'?'viewed':result.status);report($('practice'),names[type-1],items.length,records,current.mode==='flashcard')} $('ratings').hidden=true;$('submit').disabled=true;await progress()}
$('login').onsubmit=run(async()=>{await activateExamCode($('code').value);$('code').value='';msg('Đã xác thực mã.');if(activeFoundation)await openFoundation(activeFoundation,fv2);else if(!$('w51-extra').hidden)document.dispatchEvent(new CustomEvent('w51:open',{detail:activeSection}));})
$('preview').onclick=run(async()=>{const {data}=await supabase.auth.getSession();if(!data.session)throw Error('Hãy đăng nhập tại Admin trước.');if(!(await rpc('whoami')).admin)throw Error('ADMIN_REQUIRED');admin=true;if(activeFoundation)await openFoundation(activeFoundation,fv2);$('manage').hidden=false;$('w51-admin').hidden=false;$('review').hidden=false;msg('Phiên xem trước. Quyền quản trị được kiểm tra trên máy chủ.')})
$('saveMode').onclick=run(async()=>{await rpc('admin_mode',{mode:$('mode').value});await catalog();msg('Đã lưu quyền.')})
$('saveReview').onclick=run(async()=>{await rpc('admin_review',{id:current.id,status:$('status').value});await show()})
$('answer').onsubmit=run(()=>submit());$('known').onclick=run(()=>submit('known'));$('missed').onclick=run(()=>submit('missed'));$('next').onclick=run(async()=>{if(index+1<items.length){index++;await show()}});$('prev').onclick=run(async()=>{if(index>0){index--;await show()}});$('reverse').onchange=run(()=>current&&show());$('wrong').onclick=run(()=>load(type,true));const groups=[[1,2,4],[3,5,6,7,8],[9,10,11],[12,13,14],[15]];
const sections=[['Học Collocation','연어 학습','440 cụm từ'],['Luyện tập Collocation','연어 집중 연습','1.680 câu'],['Học thuộc 100 cấu trúc','핵심 문법 100 암기','300 bài tập'],['Đề thi luyện tập','실전 문제 연습','48 đề'],['Bài tập vận dụng tổng hợp','종합 응용 연습','600 bài'],['100 bí kíp trọng điểm','핵심 문형','100 bí kíp'],['Luyện 1.500 câu theo cấu trúc','문형별 훈련','100 cấu trúc'],['Thử thách phản xạ','랜덤 테스트','20 · 30 · 50 · 100 câu']];
let activeFoundation=0,activeSection=0;
const fv2=document.createElement('div');fv2.id='fv2-app';$('legacy-tools').append(fv2);$('legacy-options').hidden=true;$('wrong').hidden=true;
function home(){closeFoundation();activeFoundation=0;activeSection=0;$('learning-home').hidden=false;$('legacy-tools').hidden=true;$('practice').hidden=true;$('w51-extra').hidden=true;$('learning-home').scrollIntoView({block:'start'});}
function navigate(n){closeFoundation();activeSection=n;activeFoundation=n<=5?n:0;$('learning-home').hidden=true;$('legacy-tools').hidden=n>5;$('practice').hidden=true;$('w51-extra').hidden=n<=5;if(n<=5){$('legacy-title').textContent=String(n).padStart(2,'0')+' · '+sections[n-1][0]+' · '+sections[n-1][1];openFoundation(n,fv2);$('legacy-tools').scrollIntoView({block:'start'});}else{document.dispatchEvent(new CustomEvent('w51:open',{detail:n}));$('w51-extra').scrollIntoView({block:'start'});}}
sections.forEach((s,i)=>{const b=document.createElement('button');b.type='button';b.className='section-card';for(const [tag,cls,value] of [['span','section-number',String(i+1).padStart(2,'0')],['strong','section-name',s[0]],['span','section-ko',s[1]],['span','section-meta',s[2]],['span','section-link','Bắt đầu học →']]){const x=document.createElement(tag);x.className=cls;x.textContent=value;b.append(x)}b.onclick=()=>navigate(i+1);$('types').append(b)});document.querySelectorAll('.back-home').forEach(b=>b.onclick=home);
$('preview').hidden=true;run(async()=>{await catalog();const a=await rpc('whoami');$('preview').hidden=!a.admin;})();

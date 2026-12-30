import {ensureExamMember} from './exam-api.js'
import { attachStudentName } from './student-identity.js'
import '@fontsource-variable/noto-sans-kr'
import './listening.css'
import { supabase } from './supabase-client.js'
import { getExamSession, activateExamCode } from './exam-api.js'
import './content-protection.js'
const $=id=>document.getElementById(id), root=$('listen-screen'), notice=$('listen-notice'), player=$('listen-player')
let isAdmin=false;
const bucket='huongiu-listening-private'
const labels={DEVICE_LIMIT:'Mã đã đủ 3 thiết bị. Liên hệ giáo viên để đặt lại.',DEVICE_MISMATCH:'Thiết bị không khớp. Vui lòng nhập lại mã.',INTERNAL_ONLY:'Phần nghe chưa mở cho học viên.',ACCESS_REQUIRED:'Nhập mã truy cập TOPIK hợp lệ.',INVALID_SESSION:'Mã hoặc phiên đăng nhập đã hết hạn.',RATE_LIMIT:'Thao tác quá nhanh. Vui lòng đợi một phút.',ADMIN_REQUIRED:'Chỉ Admin được kiểm định audio.',TIME_EXPIRED:'Hết thời gian. Chỉ chấm đáp án đã lưu.',RUN_NOT_FOUND:'Không tìm thấy lượt thi.',SUBMIT_REQUIRED:'Cần nộp bài trước khi xem đáp án.',ALREADY_SUBMITTED:'Bài đã được nộp.',PRACTICE_ONLY:'Chỉ có thể xem phụ đề khi luyện tập.',INVALID_MODE:'Chế độ học không hợp lệ.'}
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text??'';if(cls)n.className=cls;return n}
const add=(p,tag,text,cls)=>{const n=el(tag,text,cls);p.append(n);return n}
let catalog=null,run=null,index=0,answers={},dirty={},clock=null,clockOffset=0,actionBusy=false,saveChain=Promise.resolve(),saveTimer=null,reviewFilter='all',reviewRows=[],mediaCache=new Map(),audio=null,audioAsset=null,audioEpoch=0,clipEnd=null,mediaMode='',audioReady=false,screenEpoch=0,activeClipId=null,qcExam=null,qcFilter="pending"
let clipCleanup=null,practiceRate=1,practiceRepeat='1',autoNext=false,autoPlayNext=false
const practicePrefs={subtitle:false,subtitleVi:false,questionVi:false};
const practiceTranscriptCache=new Map();
function resetPracticePrefs(){practicePrefs.subtitle=false;practicePrefs.subtitleVi=false;practicePrefs.questionVi=false;practiceTranscriptCache.clear()}
function message(s=''){notice.textContent=s}
function fail(e){message(labels[e.message]||e.message||'Không thể kết nối.');}
function button(p,text,fn,cls=''){const b=add(p,'button',text,cls);b.type='button';b.onclick=async()=>{if(actionBusy)return;actionBusy=true;b.disabled=true;message('');try{await fn()}catch(e){fail(e)}finally{actionBusy=false;if(b.isConnected)b.disabled=false}};return b}
function tile(p,title,sub,fn){const b=button(p,'',fn,'listen-tile');add(b,'strong',title);add(b,'small',sub);return b}
function panel(title){const p=add(root,'section','','listen-panel');if(title)add(p,'h2',title);return p}
async function rpc(action,args={}){await ensureExamMember();const {data,error}=await supabase.rpc('huongiu_listening_l42',{p_action:action,p_token:getExamSession(),p_args:args});if(error)throw Error(error.message);return data}
async function media(path){if(!path||!/^((listening\/\d+\.mp3)|(images\/listening\/\d+-\d+\.(png|jpg|jpeg|webp)))$/i.test(path))throw Error('Đường dẫn media không hợp lệ.');const saved=mediaCache.get(path);if(saved&&saved.until>Date.now())return saved.url;let url,ttl;
 if(isAdmin){const {data,error}=await supabase.storage.from(bucket).createSignedUrl(path,7200);if(error)throw Error('Không tải được audio/hình.');url=data.signedUrl;ttl=7200}
 else{const token=getExamSession();if(!token)throw Error('ACCESS_REQUIRED');const res=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/topik-listening-media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,path}),cache:'no-store'});const result=await res.json();if(!res.ok||!result.url)throw Error(result.error||'Không tải được audio/hình.');url=result.url;ttl=result.expires_in}
 mediaCache.set(path,{url,until:Date.now()+Math.max(60,ttl-300)*1000});return url}
function stopClock(){clearInterval(clock);clock=null}
function stopAudio(){resetClip();audioEpoch++;if(audio){audio.pause();audio.removeAttribute('src');audio.load()}audio=null;audioAsset=null;clipEnd=null;mediaMode='';audioReady=false;activeClipId=null;player.replaceChildren();player.hidden=true}
function clear({keepAudio=false}={}){screenEpoch++;root.replaceChildren();stopClock();if(!keepAudio)stopAudio()}
function lock(){isAdmin=false;clearTimeout(saveTimer);saveTimer=null;stopClock();stopAudio();root.replaceChildren();root.hidden=true;$('listen-nav').hidden=true;$('listen-access').hidden=false;run=null;answers={};dirty={};catalog=null;mediaCache.clear();bilingualCache.clear();resetPracticePrefs()}
async function connect(){lock();isAdmin=false;const who=await rpc('whoami');isAdmin=who.admin===true;$('listen-qc').hidden=!isAdmin;catalog=await rpc('catalog');$('listen-access').hidden=true;$('listen-nav').hidden=false;root.hidden=false;await home()}
function mountMemberGate(){
 const gate=$('listen-access');if(!gate||$('listen-member-form'))return;
 for(const p of gate.querySelectorAll('p'))if(/nội bộ|admin/i.test(p.textContent))p.textContent='Dùng mã truy cập TOPIK đã được cấp để vào học.';
 const form=add(gate,'form');form.id='listen-member-form';form.style.display='grid';form.style.gap='8px';form.style.marginTop='12px';
 const label=add(form,'label','Mã truy cập TOPIK');const input=add(label,'input');input.type='password';input.autocomplete='off';input.required=true;input.style.display='block';input.style.width='100%';
 const submit=add(form,'button','Vào học');submit.type='submit';
 form.onsubmit=async e=>{e.preventDefault();if(actionBusy)return;actionBusy=true;submit.disabled=true;try{await activateExamCode(input.value);input.value='';await connect()}catch(err){fail(err)}finally{submit.disabled=false;actionBusy=false}};
}
function back(p,fn=home){button(p,'‹ Quay lại',fn)}
async function leave(){bilingualCache.clear();resetPracticePrefs();clearTimeout(saveTimer);saveTimer=null;if(run&&!run.submitted_at&&Object.keys(dirty).length)await flush();run=null;dirty={};autoNext=false;autoPlayNext=false}
let activeCollection=null;
async function home(){await leave();clear();catalog=await rpc('catalog');const p=panel('Thư viện đề Nghe');const g=add(p,'div','','listen-grid listen-tiles-mode');for(const c of catalog.collections){tile(g,c.title_vi,c.exam_count+' đề · 3 chế độ học',()=>collection(c.id))}if(!catalog.collections.length)add(p,'p','Chưa có bộ đề được mở.');if(isAdmin)add(p,'p','Audio đã xác minh lời nói: '+catalog.qc_verified+' nhóm.','listen-muted')}
function collection(id){activeCollection=id;clear();back(root);const c=catalog.collections.find(x=>x.id===id);const p=panel(c.title_vi);const g=add(p,'div','','listen-grid listen-tiles-mode');tile(g,'Thi thử thực chiến 50 câu','Nghe liên tục · tính giờ · chấm điểm',()=>exams('exam'));tile(g,'Luyện nghe linh hoạt 50 câu','Nghe lại · tốc độ · song ngữ',()=>exams('practice_exam'));tile(g,'Luyện nghe theo dạng',currentTypes().length+' dạng · nghe lại · tốc độ · song ngữ',()=>types())}
const currentExams=()=>catalog.exams.filter(x=>x.collection_id===activeCollection)
const currentTypes=()=>catalog.types.filter(x=>x.collection_id===activeCollection)
function exams(mode='exam'){clear();back(root,()=>collection(activeCollection));const p=panel(mode==='exam'?'Thi thử thực chiến 50 câu':'Luyện nghe linh hoạt 50 câu'),g=add(p,'div','','listen-grid');g.classList.add('listen-exam-grid');for(const e of currentExams())listenExamTile(g,e,mode)}
function types(){clear();back(root,()=>collection(activeCollection));const p=panel('Luyện theo dạng'),g=add(p,'div','','listen-grid');for(const t of currentTypes())tile(g,'Dạng '+t.id,'Câu '+t.first+'–'+t.last+' · '+t.count+' câu',()=>chooseType(t))}
function chooseType(t){clear();back(root,types);const p=panel('Dạng '+t.id+' · Câu '+t.first+'–'+t.last);button(p,'Luyện cả bộ đề',()=>start({mode:'practice',type_id:t.id,collection_id:activeCollection}),'listen-primary');const g=add(p,'div','','listen-grid');for(const e of currentExams())tile(g,e.title_ko||'Kỳ '+e.exam,'Luyện riêng kỳ này',()=>start({mode:'practice',type_id:t.id,exam:e.exam,collection_id:activeCollection}))}
async function start(args){if(!confirm(args.mode==='exam'?'Bắt đầu thi? Audio phát liên tục; đồng hồ chạy trên máy chủ.':'Bắt đầu bài luyện?'))return;const s=await rpc('start',args);await load(s.id)}
async function load(id){await leave();clear();run=await rpc('get',{id});index=0;answers={...run.responses};dirty={};listenMarked.clear();listenNavigatorMode='omr';clockOffset=Date.parse(run.server_now)-Date.now();if(run.submitted_at)return review();await renderQuestion()}
async function flush(){clearTimeout(saveTimer);saveTimer=null;if(!run||run.submitted_at)return;const id=run.id;const batch={...dirty};if(!Object.keys(batch).length){await saveChain;return}const task=saveChain.catch(()=>{}).then(async()=>{await rpc('save',{id,responses:batch});if(run?.id===id)for(const [k,v] of Object.entries(batch))if(dirty[k]===v)delete dirty[k]});saveChain=task;await task}
function choose(q,n){
 if(!run||listenExpired()){message(labels.TIME_EXPIRED);return}
 if(!run.questions.some(item=>item.id===q.id))return;
 answers[q.id]=n;dirty[q.id]=n;refreshListenUI();
 clearTimeout(saveTimer);saveTimer=setTimeout(()=>flush().catch(fail),250)
}
function clockWidget(p){if(!run.deadline_at)return;const c=add(p,'span','','listen-clock');const tick=()=>{const t=Math.max(0,Math.ceil((Date.parse(run.deadline_at)-Date.now()-clockOffset)/1000));c.textContent=Math.floor(t/60)+':'+String(t%60).padStart(2,'0');if(!t){stopClock();if(audio)audio.pause();message(labels.TIME_EXPIRED);refreshListenUI()}};clock=setInterval(tick,1000);tick()}
function audioElement(){const a=document.createElement('audio');a.preload='metadata';a.playsInline=true;a.addEventListener('error',()=>{if(a===audio)message('Audio chưa tải được. Kiểm tra kết nối hoặc tải lại audio.')});return a}
async function prepareAudio(path,mode){if(audioAsset===path&&mediaMode===mode&&audioReady)return audio;const epoch=++audioEpoch;if(audio){audio.pause();audio.removeAttribute('src');audio.load()}player.replaceChildren();player.hidden=false;add(player,'p','Đang tải audio…');const url=await media(path);if(epoch!==audioEpoch)throw Error('Audio đã được thay đổi.');const a=audioElement();audio=a;audioAsset=path;mediaMode=mode;a.src=url;clipEnd=null;audioReady=true;player.replaceChildren();return a}
async function fullPlayer(q){if(audio&&audioAsset===q.audio&&mediaMode==='full')return;const a=await prepareAudio(q.audio,'full');const status=add(player,'p','Nghe liên tục · không tua hoặc phát lại trong khi thi');const controls=add(player,'div','','listen-row');button(controls,'▶ Bắt đầu / kết nối lại audio',async()=>{if(run.deadline_at&&Date.now()+clockOffset>=Date.parse(run.deadline_at))throw Error('TIME_EXPIRED');if(a.readyState<1)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Chờ audio quá lâu.')),12000);a.addEventListener('loadedmetadata',()=>{clearTimeout(timer);resolve()},{once:true});a.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Không tải được audio.'))},{once:true})});const elapsed=Math.max(0,(Date.now()+clockOffset-Date.parse(run.created_at))/1000);a.currentTime=Math.min(elapsed+Number(run.questions.find(x=>Number(x.number)===1)?.audio_group.start_seconds||0),Math.max(0,a.duration-.1));await a.play();status.textContent='Đang phát audio liên tục';controls.hidden=true});a.addEventListener('ended',()=>{status.textContent='Audio đã kết thúc. Hãy nộp bài.'});a.addEventListener('pause',()=>{if(!a.ended&&run&&!run.submitted_at){controls.hidden=false;status.textContent='Audio gián đoạn · bấm kết nối lại'}});a.controls=false;player.append(a);a.style.display='none'}
// L3.6 shared audio player — used for both practice modes and post-submit review.
const l36Style=document.createElement('style');
l36Style.id='huongiu-listening-l36-style';
l36Style.textContent=`
#listen-player .l36-wrap{padding:14px;border:1px solid #eadde3;border-radius:17px;background:#fff;color:#332b32;display:grid;gap:12px}
#listen-player .l36-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#listen-player .l36-tag{background:#f2eff1;border-radius:20px;padding:4px 10px;font-size:.86rem;font-weight:600}
#listen-player .l36-progress{margin-left:auto;font-size:.85rem;color:#74616d}
#listen-player .l36-controls{background:#fcedf2;padding:14px 16px;border-radius:16px;display:grid;gap:12px}
#listen-player .l36-center{display:flex;align-items:center;justify-content:center;gap:18px}
#listen-player .l36-icon{display:grid;place-items:center;min-width:44px;min-height:44px;padding:8px;border:0;background:transparent;color:#aa5272;border-radius:50%;cursor:pointer}
#listen-player .l36-icon svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#listen-player .l36-play{width:52px;height:52px;background:#bc6282;color:white}
#listen-player .l36-seek{width:100%;height:7px;accent-color:#bc6282;cursor:pointer;margin:4px 0}
#listen-player .l36-settings{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:.9rem;color:#67545e}
#listen-player .l36-settings select{width:auto;min-width:84px;padding:6px 8px;border:1px solid #dfbdcc;border-radius:20px;background:#fff7fa;color:#503846;font:inherit}
#listen-player .l36-toggle{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;border:1px solid #dfd6dc;background:#fff;border-radius:22px;color:#352534;padding:10px;font-weight:600;font-size:.95rem;cursor:pointer}
#listen-player .l36-toggle svg{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.8}
#listen-player .l36-toggle:focus-visible,#listen-player .l36-icon:focus-visible{outline:3px solid #ad5477;outline-offset:2px}
#listen-player .l36-transcript{white-space:pre-wrap;line-height:1.8;padding:13px 16px;border-radius:12px;background:#fbf5f8;color:#302630;overflow-wrap:anywhere}
#listen-player .l36-auto{display:flex;align-items:center;gap:8px;font-size:.85rem;color:#6e4459}
#listen-player .l36-auto input{width:auto;accent-color:#bc6282}
#listen-player .l36-wrap [hidden]{display:none!important}
@media(max-width:520px){#listen-player .l36-wrap{padding:10px;gap:9px}#listen-player .l36-controls{padding:11px}#listen-player .l36-settings{font-size:.8rem}#listen-player .l36-settings select{min-width:65px}#listen-player .l36-progress{font-size:.75rem}}
`;
document.head.append(l36Style);
const l36Icons={
 replay:'<path d="M3 11a9 9 0 1 1 2 6"/><path d="M3 4v7h7"/>',
 play:'<path d="m9 5 11 7-11 7z"/>',
 pause:'<path d="M9 5v14M15 5v14"/>',
 captions:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h4m3 0h3M7 14h3m3 0h4"/>'
};
function iconMark(parent,name){
 const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 // Only constant SVG markup defined above, never user data.
 svg.innerHTML=l36Icons[name];parent.append(svg);
}
function playerButton(p,label,icon,fn,cls='l36-icon'){
 const b=add(p,'button','',cls);b.type='button';b.title=label;b.setAttribute('aria-label',label);iconMark(b,icon);
 b.onclick=()=>Promise.resolve().then(fn).catch(fail);return b
}
function l36Select(p,label,choices,value,fn){
 const s=add(p,'select');s.setAttribute('aria-label',label);
 for(const [v,t] of choices){const o=add(s,'option',t);o.value=v}
 s.value=String(value);s.onchange=()=>fn(s.value);return s
}
const timeLabel=s=>{const n=Math.max(0,Math.floor(Number(s)||0));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
function clipKey(q,mode='clip'){return q.audio+'|'+(q.audio_group.id||'')+'|'+q.audio_group.start_seconds+'|'+q.audio_group.end_seconds+'|'+mode}
function groupPosition(q){
 const qs=run?.questions||[], keys=[...new Set(qs.map(x=>clipKey(x)))];
 const n=keys.indexOf(clipKey(q));return n>=0?(n+1)+'/'+keys.length+' nhóm':''
}
function resetClip(){
 if(clipCleanup){clipCleanup();clipCleanup=null}
 activeClipId=null;clipEnd=null;
}
async function waitMetadata(a){
 if(a.readyState>=1)return;
 await new Promise((resolve,reject)=>{
  const finish=(error)=>{clearTimeout(timeout);a.removeEventListener('loadedmetadata',ok);a.removeEventListener('error',bad);error?reject(error):resolve()};
  const ok=()=>finish(),bad=()=>finish(Error('Không tải được audio.'));
  const timeout=setTimeout(()=>finish(Error('Chờ audio quá lâu.')),12000);
  a.addEventListener('loadedmetadata',ok,{once:true});a.addEventListener('error',bad,{once:true})
 })
}
async function clipPlayer(q,mode='clip',subtitleHost=null){
 const key=clipKey(q,mode);
 if(audio&&audioAsset===q.audio&&mediaMode===mode&&activeClipId===key)return;
 resetClip();
 const a=await prepareAudio(q.audio,mode);
 activeClipId=key;a.pause();a.playbackRate=practiceRate;
 const start=Number(q.audio_group.start_seconds),end=Number(q.audio_group.end_seconds),duration=end-start;
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||duration<=0)throw Error('Mốc audio không hợp lệ.');
 const capturedRun=run?.id;
 const still=()=>audio===a&&activeClipId===key&&(!capturedRun||run?.id===capturedRun);
 const ac=new AbortController();let interval=null,completed=0,ending=false,started=false,finished=false;
 const chosenRepeat=()=>practiceRepeat==='infinite'?Infinity:Number(practiceRepeat);
 const clearTick=()=>{if(interval!==null){clearInterval(interval);interval=null}};
 clipCleanup=()=>{ac.abort();clearTick();a.pause()};
 player.replaceChildren();player.hidden=false;
 const wrap=add(player,'div','','l36-wrap');
 const header=add(wrap,'div','','l36-head');
 add(header,'span','Kỳ '+q.exam,'l36-tag');
 add(header,'strong','Câu '+q.audio_group.questions.join('–'));
 const gp=groupPosition(q);if(gp)add(header,'span',gp,'l36-progress');
 const controls=add(wrap,'div','','l36-controls'),center=add(controls,'div','','l36-center');
 const seek=add(controls,'input','','l36-seek');seek.type='range';seek.min='0';seek.max=String(duration);seek.step='.05';seek.value='0';seek.setAttribute('aria-label','Vị trí trong đoạn nghe');
 const settings=add(controls,'div','','l36-settings');
 const time=add(settings,'span','0:00 / '+timeLabel(duration));
 const speed=l36Select(settings,'Tốc độ nghe',[['0.75','0.75x'],['0.9','0.9x'],['1','1x'],['1.25','1.25x']],practiceRate,v=>{practiceRate=Number(v);a.playbackRate=practiceRate});
 const repeat=l36Select(settings,'Số lượt nghe',[['1','Lặp 1 lần'],['2','Lặp 2 lần'],['3','Lặp 3 lần'],['infinite','Liên tục']],practiceRepeat,v=>{practiceRepeat=v;completed=0});
 const redraw=()=>{const t=started?Math.min(duration,Math.max(0,a.currentTime-start)):0;seek.value=String(t);time.textContent=timeLabel(t)+' / '+timeLabel(duration)};
 const playAt=async(reset=false)=>{
   await waitMetadata(a);if(!still())return;
   a.playbackRate=practiceRate;
   if(reset||finished||!started||a.currentTime<start||a.currentTime>=end-.015){a.currentTime=start;completed=0;finished=false}
   started=true;
   redraw();await a.play()
 };
 const replay=playerButton(center,'Nghe lại từ đầu','replay',()=>playAt(true));
 const play=playerButton(center,'Phát / tiếp tục','play',()=>playAt(false),'l36-icon l36-play');
 const pause=playerButton(center,'Tạm dừng','pause',()=>a.pause());
 seek.oninput=async()=>{try{
  const wanted=Number(seek.value);await waitMetadata(a);if(!still())return;
  started=true;finished=false;a.currentTime=start+Math.min(wanted,Math.max(0,duration-.02));redraw()
 }catch(e){if(still())fail(e)}};
 const autoEligible=mode==='clip'&&run?.mode==='practice_exam'&&!run.submitted_at;
 if(autoEligible){const row=add(wrap,'label','','l36-auto'), cb=add(row,'input');cb.type='checkbox';cb.checked=autoNext;row.append(document.createTextNode('Tự phát nhóm tiếp theo sau khi nghe xong'));cb.onchange=()=>{autoNext=cb.checked}}
 const boundary=async()=>{
  if(!still()||!started||ending||finished||a.seeking)return;
  redraw();if(a.currentTime<end&&!a.ended)return;
  ending=true;a.pause();completed++;
  try{
   if(completed<chosenRepeat()){
    a.currentTime=start;await a.play()
   }else{
    finished=true;clearTick();a.currentTime=Math.min(end,a.duration||end);redraw();
    if(autoEligible&&autoNext&&!actionBusy&&run?.id===capturedRun){
     const next=run.questions.findIndex((x,i)=>i>index&&clipKey(x)!==key);
     if(next>=0){autoPlayNext=true;await move(next)}
    }
   }
  }catch(e){if(still())fail(e)}finally{ending=false}
 };
 a.addEventListener('timeupdate',()=>{redraw();void boundary()},{signal:ac.signal});
 a.addEventListener('ended',()=>{void boundary()},{signal:ac.signal});
 a.addEventListener('play',()=>{clearTick();interval=setInterval(()=>{void boundary()},35)},{signal:ac.signal});
 a.addEventListener('pause',clearTick,{signal:ac.signal});
 a.addEventListener('loadedmetadata',()=>{if(still()&&!started){a.currentTime=start;redraw()}},{signal:ac.signal});
 if(a.readyState>=1){a.currentTime=start;redraw()}
 // Review retains its own subtitle pane; live practice uses the fixed study toolbar.
 const allowSubtitle=(mode==='clip'&&run?.submitted_at&&typeof q.transcript_ko==='string');
 if(allowSubtitle){
  const subtitleContainer=subtitleHost||wrap;
  const toggle=add(subtitleContainer,'button','','l36-toggle');toggle.type='button';iconMark(toggle,'captions');
  const label=add(toggle,'span','Hiện phụ đề');
  const sub=add(subtitleContainer,'div','','l36-transcript');sub.hidden=true;toggle.setAttribute('aria-expanded','false');
  const transcriptContent=el('div','','listen-transcript-content');
  const viToggle=add(sub,'button','Hiện bản dịch phụ đề','l41-toggle');viToggle.type='button';viToggle.setAttribute('aria-expanded','false');
  if(subtitleHost)sub.append(transcriptContent);else sub.insertBefore(transcriptContent,viToggle);
  let viVisible=false;
  viToggle.onclick=async()=>{
   if(!still())return;
   if(viVisible){renderKoreanTranscript(transcriptContent,text);viVisible=false;viToggle.textContent='Hiện bản dịch phụ đề';viToggle.setAttribute('aria-expanded','false');return}
   viToggle.disabled=true;
   try{const d=await bilingual(q);if(!still())return;renderBilingualTranscript(transcriptContent,d);viVisible=true;viToggle.textContent='Ẩn bản dịch phụ đề';viToggle.setAttribute('aria-expanded','true')}
   catch(e){if(still())fail(e)}finally{if(still())viToggle.disabled=false}
  };
  let text=typeof q.transcript_ko==='string'?q.transcript_ko:null;
  toggle.onclick=async()=>{
   if(!still())return;
   if(!sub.hidden){sub.hidden=true;label.textContent='Hiện phụ đề';toggle.setAttribute('aria-expanded','false');return}
   toggle.disabled=true;
   try{
    if(text===null){label.textContent='Đang tải phụ đề…';const result=await rpc('transcript',{id:capturedRun,question_id:q.id});if(!still())return;if(result.group_id!==q.audio_group.id)throw Error('Phụ đề không khớp đoạn nghe.');text=result.transcript_ko||''}
    if(!still())return;if(!viVisible)renderKoreanTranscript(transcriptContent,text);sub.hidden=false;label.textContent='Ẩn phụ đề';toggle.setAttribute('aria-expanded','true')
   }catch(e){if(still()){fail(e);label.textContent='Hiện phụ đề'}}finally{if(still())toggle.disabled=false}
  };
  // A submitted review may display the Korean transcript already provided by the
  // review RPC. No automatic fetch and no automatic translation request.
  if(subtitleHost&&run?.submitted_at&&text!==null){
   renderKoreanTranscript(transcriptContent,text);
   sub.hidden=false;label.textContent='Ẩn phụ đề';toggle.setAttribute('aria-expanded','true');
  }
 }else if(subtitleHost){
  add(subtitleHost,'p','Chưa có phụ đề cho câu này.','listen-muted');
 }
 a.controls=false;a.style.display='none';player.append(a);
 if(autoPlayNext&&autoEligible){autoPlayNext=false;await playAt(true)}
}


// L4.1: only request translations after an explicit click, for an owned practice or submitted run.
const bilingualCache=new Map();
async function bilingual(q){
 if(!run||(!run.submitted_at&&!['practice','practice_exam'].includes(run.mode)))throw Error('PRACTICE_ONLY');
 const key=run.id+'|'+q.id;
 if(bilingualCache.has(key))return bilingualCache.get(key);
 const data=await rpc('bilingual',{id:run.id,question_id:q.id});
 if(!data||data.question_id!==q.id||data.group_id!==q.audio_group.id)throw Error('Bản dịch không khớp câu hỏi.');
 bilingualCache.set(key,data);return data;
}
function questionTranslation(p,q,{host=p,short=false,initial=false,onBefore=null,onChange=null}={}){
 if(!run||(!run.submitted_at&&!['practice','practice_exam'].includes(run.mode)))return;
 const rid=run.id;
 const btn=add(host,'button',short?'Dịch đề/PA':'Hiện bản dịch đề và phương án','l41-toggle'+(short?' listen-study-action':''));btn.type='button';btn.setAttribute('aria-expanded','false');
 let nodes=[],visible=false;
 const status=short?el('p','','listen-translation-status'):null;
 if(status){status.hidden=true;status.setAttribute('role','status');p.insertBefore(status,p.querySelector('.listen-instruction'))}
 const show=(parent,text)=>{if(parent&&typeof text==='string'&&text.trim())nodes.push(add(parent,'span',reflowListeningQuestion(text),'l41-vi'))};
 const update=()=>{
  btn.textContent=short?(visible?'Ẩn dịch đề/PA':'Dịch đề/PA'):(visible?'Ẩn bản dịch đề và phương án':'Hiện bản dịch đề và phương án');
  btn.setAttribute('aria-expanded',String(visible));
 };
 const inform=text=>{if(status){status.textContent=text;status.hidden=!text}};
 const setVisible=async value=>{
  if(!btn.isConnected||run?.id!==rid)return;
  if(!value){nodes.forEach(n=>n.remove());nodes=[];visible=false;inform('');update();onChange?.(false);return}
  if(visible||btn.disabled)return;
  btn.disabled=true;btn.textContent=short?'Đang tải…':'Đang tải bản dịch…';inform('');
  try{
   const d=await bilingual(q);
   if(!btn.isConnected||run?.id!==rid)return;
   show(p.querySelector('.listen-instruction'),d.instruction_vi);
   show(p.querySelector('.listen-prompt'),d.prompt_vi);
   if(Array.isArray(d.options_vi)){
    const opts=p.querySelectorAll('.listen-option');
    if(opts.length!==4||d.options_vi.length!==4)throw Error('Bản dịch phương án không khớp.');
    opts.forEach((o,i)=>show(o,d.options_vi[i]));
   }
   visible=true;
   if(q.image&&q.options.every(o=>!String(o.text_ko??'').trim())){
    inform('Câu chọn hình: phương án ①–④ là hình ảnh, không có chữ để dịch.');
   }else if(!nodes.length){
    inform('Chưa có bản dịch cho câu này.');
   }
   onChange?.(true);update();
  }catch(e){
   nodes.forEach(n=>n.remove());nodes=[];visible=false;
   if(btn.isConnected&&run?.id===rid){inform('Không tải được bản dịch. Hãy thử lại.');fail(e);onChange?.(false);update()}
  }finally{btn.disabled=false}
 };
 btn.onclick=()=>{onBefore?.();return setVisible(!visible)};
 if(initial)void setVisible(true);
 return {button:btn,setVisible};
}

// A fixed toolbar for practice modes only. Moving within the same audio group
// remounts these question-scoped controls without restarting playback.
function mountPracticeTools(toolbar,paper,questionPane,p,q,caption){
 if(!run||run.submitted_at||!['practice','practice_exam'].includes(run.mode))return;
 const rid=run.id;
 const still=()=>toolbar.isConnected&&run?.id===rid&&run.questions[index]?.id===q.id;
 const wide=()=>typeof window.matchMedia==='function'&&window.matchMedia('(min-width:1280px) and (pointer:fine)').matches;
 const subButton=add(toolbar,'button','Hiện phụ đề','listen-study-action');
 const viButton=add(toolbar,'button','Dịch phụ đề','listen-study-action');
 subButton.type=viButton.type='button';
 add(caption,'h3','Phụ đề · 듣기 지문');
 const content=add(caption,'div','','listen-transcript-content');
 content.setAttribute('aria-live','polite');
 let request=0;
 const renderState=()=>{
  const open=practicePrefs.subtitle;
  caption.hidden=!open;paper.classList.toggle('has-subtitle',open);
  subButton.textContent=open?'Ẩn phụ đề':'Hiện phụ đề';
  viButton.textContent=open&&practicePrefs.subtitleVi?'Ẩn dịch phụ đề':'Dịch phụ đề';
  subButton.setAttribute('aria-expanded',String(open));
  viButton.setAttribute('aria-pressed',String(open&&practicePrefs.subtitleVi));
 };
 const setSubtitle=async(open)=>{
  if(!still())return;
  practicePrefs.subtitle=open;const job=++request;renderState();
  if(!open)return;
  caption.scrollTop=0;content.textContent='Đang tải phụ đề…';
  try{
   if(practicePrefs.subtitleVi){
    const d=await bilingual(q);
    if(still()&&job===request){if(!d.transcript_ko){content.textContent='Chưa có phụ đề.'}else renderBilingualTranscript(content,d)}
   }else{
    const key=rid+'|'+q.audio_group.id;
    let text=practiceTranscriptCache.get(key);
    if(text===undefined){
     const result=await rpc('transcript',{id:rid,question_id:q.id});
     if(result.group_id!==q.audio_group.id)throw Error('Phụ đề không khớp đoạn nghe.');
     text=result.transcript_ko||'';
     if(run?.id===rid)practiceTranscriptCache.set(key,text);
    }
    if(still()&&job===request)renderKoreanTranscript(content,text);
   }
  }catch(e){if(still()&&job===request){content.textContent='Không tải được phụ đề. Ẩn rồi mở lại để thử lại.';fail(e)}}
 };
 subButton.onclick=()=>setSubtitle(!practicePrefs.subtitle);
 viButton.onclick=()=>{
  if(!still())return;
  practicePrefs.subtitleVi=practicePrefs.subtitle?!practicePrefs.subtitleVi:true;
  return setSubtitle(true);
 };
 questionTranslation(p,q,{
  host:toolbar,short:true,initial:practicePrefs.questionVi,
  onBefore:()=>{if(practicePrefs.subtitle&&!wide())void setSubtitle(false);questionPane.scrollTop=0},
  onChange:value=>{if(still())practicePrefs.questionVi=value}
 });
 renderState();
 if(practicePrefs.subtitle)void setSubtitle(true);
}
// Display-only normalization. Join soft wraps within a speaker's turn,
 // never merge the male/female speaker labels or change bilingual alignment.
function reflowSpokenLine(value){
 return String(value??'').replace(/\r\n?/g,'\n').replace(/[ \t\u00a0]*\n[ \t\u00a0]*/g,' ').trim();
}
// PDF transcripts may contain double breaks or Unicode line separators
// within a single spoken turn. Only a speaker label starts a new row.
function normalizeTranscriptBreaks(value){
 return String(value??'').replace(/\r\n?|[\u0085\u2028\u2029\u000b\u000c]/g,'\n')
  .replace(/[\u00a0\u2007\u202f]/g,' ');
}
function reflowTranscriptTurn(value){
 return normalizeTranscriptBreaks(value).replace(/\s+/g,' ').trim();
}
function formatTranscript(value){
 const raw=normalizeTranscriptBreaks(value);
 const markers=[...raw.matchAll(/(?<!\S)(?:남자|여자)(?:[ \t]*\d+)?[ \t]*(?:[:：]|(?=-{3,}))/g)];
 if(!markers.length)return reflowTranscriptTurn(raw);
 const lines=[reflowTranscriptTurn(raw.slice(0,markers[0].index))];
 markers.forEach((m,i)=>lines.push(reflowTranscriptTurn(raw.slice(m.index,markers[i+1]?.index??raw.length))));
 return lines.filter(Boolean).join('\n');
}
function renderKoreanTranscript(p,value){
 const text=formatTranscript(value);
 p.textContent='';
 if(!text){p.textContent='Chưa có phụ đề.';return}
 // Render real block rows per speaker instead of preformatted PDF whitespace.
 for(const line of text.split('\n'))add(p,'div',line,'l41-ko');
}
// Question text is plain text. Keep labeled/list/ordering fragments separate.
function reflowListeningQuestion(value){
 const raw=String(value??'').replace(/\r\n?/g,'\n');
 if(/^\s*(?:[①②③④㉠㉡㉢㉣※]|\([가나다라ㄱㄴㄷㄹ]\)|[가나다라][.)]|\d+[.)]|[-•]\s)/m.test(raw))return raw;
 return raw.split(/\n[ \t]*\n+/).map(reflowSpokenLine).join('\n\n');
}
function splitKorean(t){
 const ms=[...t.matchAll(/(?<!\S)(남자|여자)\s*(?:[:：]\s*|(?=-{3,}))/g)];
 if(!ms.length)return [['D',t.trim()]];
 const rows=[];if(t.slice(0,ms[0].index).trim())rows.push(['D',t.slice(0,ms[0].index).trim()]);
 ms.forEach((m,i)=>rows.push([m[1]==='남자'?'M':'F',t.slice(m.index+m[0].length,ms[i+1]?.index??t.length).trim()]));
 return rows;
}
// The bilingual source is stored per speaker turn, not per individual sentence.
 // Pair by order only when sentence counts and question boundaries agree.
 // Otherwise retain the original complete turn; never invent or omit a translation.
function splitSubtitleSentences(value){
 const text=reflowTranscriptTurn(value);
 if(!text)return [];
 const parts=[];let start=0;
 const ends=[...text.matchAll(/[.!?。！？]+["'’”」』)\]]*(?=\s|$)/g)];
 for(const m of ends){
  const end=m.index+m[0].length;
  const marks=m[0].match(/^[.!?。！？]+/)?.[0]||'';
  // Ellipses may indicate a pause within the same sentence.
  if(/^\.{2,}$/.test(marks)&&end<text.length)continue;
  // Ignore initials and common abbreviations instead of splitting them.
  if(marks==='.'&&end<text.length&&/(?:\b[A-Z]|\b(?:TP|TS|PGS|GS|ThS|Mr|Mrs|Dr|Ms|v\.v))$/.test(text.slice(0,m.index)))continue;
  const part=text.slice(start,end).trim();
  if(part)parts.push(part);
  start=end;
 }
 const tail=text.slice(start).trim();
 if(tail)parts.push(tail);
 return parts;
}
function alignSubtitleSentences(ko,vi){
 const korean=reflowTranscriptTurn(ko),vietnamese=reflowTranscriptTurn(vi);
 const k=splitSubtitleSentences(korean),v=splitSubtitleSentences(vietnamese);
 const question=s=>/[?？]["'’”」』)\]]*$/.test(s);
 if(k.length===v.length&&k.length>0&&k.every((sentence,i)=>question(sentence)===question(v[i]))){
  return k.map((sentence,i)=>({ko:sentence,vi:v[i],grouped:false}));
 }
 return [{ko:korean,vi:vietnamese,grouped:Math.max(k.length,v.length)>1}];
}
function renderBilingualTranscript(p,d){
 const k=splitKorean(normalizeTranscriptBreaks(d.transcript_ko)),v=d.turns_vi;
 if(!Array.isArray(v)||k.length!==v.length||k.some((x,i)=>x[0]!==v[i]?.[0]))throw Error('Bản dịch phụ đề không khớp lời thoại.');
 p.textContent='';
 k.forEach(([sp,t],i)=>{
  const row=add(p,'div','','l41-turn');
  for(const [j,pair] of alignSubtitleSentences(t,v[i][1]).entries()){
   const block=add(row,'div','','l41-pair');
   if(pair.grouped)add(block,'div','Bản dịch theo cụm câu','l41-group-note');
   add(block,'div',(j===0?{M:'남자: ',F:'여자: ',D:''}[sp]:'')+pair.ko,'l41-ko');
   if(pair.vi)add(block,'div',(j===0?{M:'Nam: ',F:'Nữ: ',D:''}[sp]:'')+pair.vi,'l41-vi');
  }
 });
}
const l41Style=document.createElement('style');
l41Style.textContent=`
.l41-toggle{display:block;width:100%;border:1px solid #dfd6dc;background:#fff;border-radius:18px;padding:10px;color:#392b33;font-weight:600;margin:10px 0;cursor:pointer}
.l41-vi{display:block!important;color:#79616e;font-size:.91em;font-weight:400;line-height:1.55;white-space:pre-wrap;margin-top:5px;overflow-wrap:anywhere;text-align:left}
.listen-option.selected .l41-vi,.listen-option.correct .l41-vi,.listen-option.incorrect .l41-vi{color:inherit}
.l41-turn{padding:9px 0;border-bottom:1px solid #e9dbe3}
.l41-turn:last-child{border-bottom:0}
`;
document.head.append(l41Style);

function numbers(p,qs,current,fn,mode){const detail=add(p,'details');detail.open=false;add(detail,'summary',mode==='review'?'Chọn câu để chữa bài':'Danh sách câu hỏi');const grid=add(detail,'div','','listen-numbers');for(const [i,q] of qs.entries()){const b=button(grid,run.mode==='practice'?''+(run.questions.findIndex(x=>x.id===q.id)+1):''+q.number,()=>fn(i));if(i===current)b.classList.add('current');if(mode==='review'){if(q.response===q.answer)b.classList.add('right');else if(q.response!=null)b.classList.add('wrong')}else if(answers[q.id])b.classList.add('answered')}}
async function imageFor(p,q){if(!q.image)return;const img=add(p,'img','','listen-image');img.alt='Bốn phương án hình ảnh câu '+q.number;img.loading='eager';try{img.src=await media(q.image)}catch(e){img.remove();add(p,'p','Không tải được hình câu '+q.number,'listen-muted');fail(e)}}
async function move(i){if(!run||i<0||i>=run.questions.length){autoPlayNext=false;return}if(run.mode!=='exam'&&clipKey(run.questions[i])!==clipKey(run.questions[index])){resetClip();if(audio)audio.pause()}try{await flush()}catch(e){if(e.message!=='TIME_EXPIRED'){autoPlayNext=false;throw e}dirty={}}index=i;await renderQuestion()}
// Smart exam presentation. No change to audio playback, RPC, timing or grading.
let listenNavigatorMode='omr', listenMarked=new Set();
function listenExpired(){return !!(run?.deadline_at&&Date.now()+clockOffset>=Date.parse(run.deadline_at))}
function refreshListenUI(){
 if(!run)return;
 const qs=run.questions, q=qs[index], total=qs.length;
 const done=qs.filter(item=>answers[item.id]!=null).length;
 for(const b of root.querySelectorAll('.listen-live-question .listen-option')){
  const active=Number(b.dataset.choice)===Number(answers[q.id]);
  b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));b.disabled=listenExpired();
 }
 const count=root.querySelector('.listen-count');if(count)count.textContent=done+'/'+total+' câu';
 const meter=root.querySelector('.listen-live-progress');if(meter){meter.max=total;meter.value=done}
 for(const row of root.querySelectorAll('[data-listen-row]')){
  const i=Number(row.dataset.listenRow),item=qs[i];if(!item)continue;
  const value=answers[item.id],flag=listenMarked.has(item.id);
  row.classList.toggle('answered',value!=null);
  row.classList.toggle('current',i===index);
  row.classList.toggle('flagged',flag);
  const jump=row.matches('button')?row:row.querySelector('.listen-omr-number');
  if(jump){
   jump.setAttribute('aria-current',String(i===index));
   jump.setAttribute('aria-label','Câu '+(i+1)+(value!=null?', đã chọn '+value:', chưa làm')+(flag?', xem lại':''));
  }
  for(const b of row.querySelectorAll('[data-listen-answer]')){
   const active=Number(b.dataset.listenAnswer)===Number(value);
   b.classList.toggle('filled',active);b.setAttribute('aria-pressed',String(active));b.disabled=listenExpired();
  }
 }
 for(const b of root.querySelectorAll('.listen-first-blank'))b.disabled=done===total;
 const flag=root.querySelector('.listen-live-flag');
 if(flag){const active=listenMarked.has(q.id);flag.textContent=active?'⚑ Đã đánh dấu':'⚐ Xem lại';flag.setAttribute('aria-pressed',String(active))}
}
function listenNavigator(parent,mode,onSwitch,onJump,onChoose,inDialog=false){
 const host=add(parent,'section','','listen-navigator');
 const head=add(host,'div','','listen-nav-title');add(head,'strong','답안지');add(head,'span','Phiếu trả lời');
 const tabs=add(host,'div','','listen-nav-tabs');
 for(const [v,label] of [['grid','Số câu'],['omr','OMR']]){
  const b=add(tabs,'button',label);b.type='button';b.setAttribute('aria-pressed',String(v===mode));b.onclick=()=>onSwitch(v)
 }
 const legend=add(host,'div','','listen-legend');
 for(const [cls,label] of [['done','Đã chọn'],['blank','Chưa làm'],['flag','Xem lại']]){
  const item=add(legend,'span');add(item,'i','',cls);item.append(document.createTextNode(label))
 }
 const qs=run.questions, total=qs.length;
 function jump(p,i,cls){const b=button(p,String(i+1),()=>onJump(i),cls);return b}
 if(mode==='grid'){
  const grid=add(host,'div','','listen-live-numbers');
  qs.forEach((q,i)=>{const b=jump(grid,i,'listen-jump');b.dataset.listenRow=String(i)})
 }else{
  const sheet=add(host,'div','','listen-omr');
  const half=(inDialog||total<20)?total:Math.ceil(total/2);
  for(let start=0;start<total;start+=half){
   const block=add(sheet,'div','','listen-omr-block'), headings=add(block,'div','','listen-omr-head');
   for(const v of ['#','1','2','3','4'])add(headings,'span',v);
   for(let i=start;i<Math.min(start+half,total);i++){
    const row=add(block,'div','','listen-omr-row');row.dataset.listenRow=String(i);
    jump(row,i,'listen-omr-number');
    for(let n=1;n<=4;n++){
     const b=button(row,String(n),()=>onChoose(i,n),'listen-omr-bubble');b.dataset.listenAnswer=String(n);
     b.setAttribute('aria-label','Câu '+(i+1)+', phương án '+n)
    }
   }
  }
 }
 button(host,'Đến câu chưa làm →',()=>{const i=qs.findIndex(q=>answers[q.id]==null);if(i>=0)return onJump(i)},'listen-first-blank').disabled=qs.every(q=>answers[q.id]!=null)
 return host;
}
async function chooseListenSheet(i,n){
 if(!run||listenExpired()){message(labels.TIME_EXPIRED);return}
 const item=run.questions[i];if(!item)return;
 // Use the same response map and autosave as a direct answer.
 choose(item,n);if(i!==index)await move(i)
}
function openListenSheet(){
 const dialog=add(root,'dialog','','listen-sheet-dialog');dialog.setAttribute('aria-label','Phiếu trả lời');
 const bar=add(dialog,'div','','listen-dialog-head');add(bar,'strong','Phiếu trả lời · 답안지');
 const close=add(bar,'button','Đóng');close.type='button';close.onclick=()=>dialog.close();
 const holder=add(dialog,'div');
 const jump=async i=>{dialog.close();await move(i)};
 const pick=async(i,n)=>{dialog.close();await chooseListenSheet(i,n)};
 const draw=mode=>{listenNavigatorMode=mode;holder.replaceChildren();listenNavigator(holder,mode,draw,jump,pick,true);refreshListenUI()};
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});draw(listenNavigatorMode);
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
}
function listenExamTile(p,e,mode){
 const b=button(p,'',()=>start({mode,exam:e.exam,collection_id:activeCollection}),'listen-exam-card');
 const cover=add(b,'span','','listen-exam-cover');
 add(cover,'span','HUONGIU','listen-card-brand');add(cover,'span','TOPIK II 기출문제','listen-card-ko');
 add(cover,'strong',e.title_ko||'Kỳ '+e.exam);
 const details=add(b,'span','','listen-card-info');
 add(details,'small',mode==='exam'?e.questions+' câu · '+Math.ceil(e.duration/60)+' phút audio':e.questions+' câu · Không giới hạn thời gian');
 add(details,'span',mode==='exam'?'Làm bài · 시험 시작 →':'Luyện nghe →','listen-card-cta');
 return b
}

async function renderQuestion(){
 const q=run.questions[index], keep=run.mode==='exam', rid=run.id;
 clear({keepAudio:true});
 const practice=!keep&&!run.submitted_at&&['practice','practice_exam'].includes(run.mode);
 const live=add(root,'div','',practice?'listen-live listen-practice-live':'listen-live');
 const header=add(live,'header','','listen-live-header');
 add(header,'span','✿ HUONGIU','listen-live-brand');
 const session=add(header,'div','','listen-live-session');
 add(session,'small','TOPIK II · 듣기');
 add(session,'strong',run.mode==='exam'?'Thi thử · Kỳ '+run.exam:run.mode==='practice_exam'?'Luyện 50 câu · Kỳ '+run.exam:'Luyện theo dạng '+run.type_id);
 add(header,'span','','listen-count');clockWidget(header);
 if(!run.deadline_at)add(header,'span','Luyện tập','listen-live-label');
 button(header,'Thoát',async()=>{if(confirm('Rời phòng thi? Bạn có thể tiếp tục từ lịch sử làm bài.'))await home()},'listen-live-exit');
 button(header,'Nộp bài',submit,'listen-primary listen-live-submit');
 const meter=add(header,'progress','','listen-live-progress');meter.setAttribute('aria-label','Tiến độ làm bài');
 const toolbar=practice?add(live,'div','','listen-study-toolbar'):null;
 if(toolbar)toolbar.setAttribute('aria-label','Công cụ luyện nghe');
 const paper=add(live,'article','',practice?'listen-live-question listen-practice-paper':'listen-live-question');
 const questionPane=practice?add(paper,'div','','listen-practice-question-pane'):paper;
 const p=add(questionPane,'div','','listen-live-card');
 const heading=add(p,'div','','listen-question-head');
 const title=add(heading,'div','','listen-question-title');add(title,'span',String(index+1).padStart(2,'0'),'listen-number-badge');add(title,'h2','Câu '+(index+1)+' · 문항 '+q.number);
 const flag=add(heading,'button','','listen-live-flag');flag.type='button';flag.onclick=()=>{if(listenMarked.has(q.id))listenMarked.delete(q.id);else listenMarked.add(q.id);refreshListenUI()};
 add(p,'p','TOPIK '+q.exam+'회','listen-muted');
 add(p,'p',reflowListeningQuestion(q.instruction_ko),'listen-instruction');
 if(q.prompt_ko)add(p,'div',reflowListeningQuestion(q.prompt_ko),'listen-prompt');
 // Keep the question visible while a private image loads.
 const imageTask=imageFor(p,q);
 const opts=add(p,'div','','listen-options');
 for(const o of q.options){
  const b=add(opts,'button',['①','②','③','④'][o.number-1]+(o.text_ko?'  '+reflowListeningQuestion(o.text_ko):''),'listen-option');
  b.type='button';b.dataset.choice=o.number;b.onclick=()=>choose(q,o.number)
 }
 if(practice){const caption=add(paper,'aside','','listen-practice-caption');caption.hidden=true;mountPracticeTools(toolbar,paper,questionPane,p,q,caption)}
 const side=add(live,'aside','','listen-live-sidebar');
 const draw=mode=>{listenNavigatorMode=mode;side.replaceChildren();listenNavigator(side,mode,draw,move,chooseListenSheet);refreshListenUI()};
 draw(listenNavigatorMode);
 const foot=add(live,'footer','','listen-live-footer');
 button(foot,'← Câu trước',()=>move(index-1)).disabled=index===0;
 button(foot,'Phiếu trả lời',openListenSheet,'listen-mobile-sheet');
 button(foot,'Câu tiếp theo →',()=>move(index+1),'listen-primary').disabled=index===run.questions.length-1;
 refreshListenUI();
 await imageTask;
 if(run?.id!==rid||run.questions[index]?.id!==q.id||!live.isConnected)return;
 try{if(keep)await fullPlayer(q);else await clipPlayer(q)}catch(e){fail(e)}
}

async function submit(){if(!confirm('Nộp bài? Sau khi nộp không thể sửa đáp án.'))return;try{await flush()}catch(e){if(e.message!=='TIME_EXPIRED')throw e;dirty={};if(!confirm('Hết giờ. Nộp đáp án đã lưu trên máy chủ?'))return}await rpc('submit',{id:run.id});await review()}
async function review(){stopAudio();run=await rpc('review',{id:run.id});dirty={};reviewRows=run.questions;reviewFilter='all';index=0;await showReview()}
async function showReview(focusQuestion=false){
 clear();
 const p=panel('Kết quả bài làm');p.classList.add('listen-review-panel');
 const right=reviewRows.filter(q=>q.response===q.answer).length;
 const wrong=reviewRows.filter(q=>q.response!=null&&q.response!==q.answer).length;
 const skipped=reviewRows.length-right-wrong;
 const rec=add(p,'div','','listen-receipt');
 add(rec,'p',skipped===0?'ĐÃ HOÀN THÀNH BÀI':'ĐÃ NỘP BÀI');
 add(rec,'strong',run.score+'/'+(reviewRows.length*2)+' điểm');
 add(rec,'p',right+' đúng · '+wrong+' sai · '+skipped+' bỏ trống');
 add(rec,'p',(run.mode==='exam'?'Thi thử thực chiến':run.mode==='practice_exam'?'Luyện nghe linh hoạt':'Luyện theo dạng')+' · HUONGIU · TOPIK II 듣기 · '+new Date(run.submitted_at).toLocaleString('vi-VN'));
 attachStudentName(rec);
 const filters=add(p,'div','','listen-filter');
 for(const [id,label] of [['all','Tất cả'],['wrong','Câu sai'],['skip','Bỏ trống'],['right','Câu đúng']]){
  const b=button(filters,label,()=>{reviewFilter=id;index=0;return showReview(true)});
  b.setAttribute('aria-pressed',String(reviewFilter===id))
 }
 const qs=reviewRows.filter(q=>reviewFilter==='all'||(reviewFilter==='wrong'&&q.response!=null&&q.response!==q.answer)||(reviewFilter==='skip'&&q.response==null)||(reviewFilter==='right'&&q.response===q.answer));
 if(!qs.length){add(p,'p','Không có câu trong nhóm này.');return}
 index=Math.min(index,qs.length-1);
 numbers(p,qs,index,i=>{index=i;return showReview(true)},'review');
 const q=qs[index];
 const desk=add(p,'div','','listen-review-desk');
 const question=add(desk,'article','','listen-review-question');
 add(question,'h3','Kỳ '+q.exam+' · Câu '+q.number);
 add(question,'p',reflowListeningQuestion(q.instruction_ko),'listen-instruction');
 if(q.prompt_ko)add(question,'div',reflowListeningQuestion(q.prompt_ko),'listen-prompt');
 const imageTask=imageFor(question,q);
 for(const o of q.options){
  const b=add(question,'div',['①','②','③','④'][o.number-1]+(o.text_ko?'  '+reflowListeningQuestion(o.text_ko):'')+(o.number===q.answer?' ✓ Đáp án':o.number===q.response?' · Bạn chọn':''),'listen-option '+(o.number===q.answer?'correct':o.number===q.response?'incorrect':''));
  b.style.padding='12px';b.style.borderRadius='12px';
 }
 questionTranslation(question,q);
 const subtitle=add(desk,'aside','','listen-review-subtitle');
 add(subtitle,'h3','Phụ đề · 듣기 지문');
 const row=add(p,'div','','listen-foot listen-review-foot');
 button(row,'‹ Câu trước',()=>{index--;return showReview(true)}).disabled=index===0;
 button(row,'Câu tiếp ›',()=>{index++;return showReview(true)}).disabled=index===qs.length-1;
 await imageTask;
 if(!desk.isConnected)return;
 try{await clipPlayer(q,'clip',subtitle)}catch(e){fail(e)}
 if(focusQuestion&&desk.isConnected)desk.scrollIntoView({block:'start'});
}
async function history(){await leave();clear();const p=panel('Lịch sử bài Nghe');const rows=await rpc('history');if(!rows.length)add(p,'p','Chưa có lượt thi.');const g=add(p,'div','','listen-grid');for(const r of rows)tile(g,r.mode==='exam'?'Thi thử · Kỳ '+r.exam:r.mode==='practice_exam'?'Luyện 50 câu · Kỳ '+r.exam:'Luyện dạng '+r.type_id,(r.submitted_at?r.score+'/'+r.total*2+' điểm':'Tiếp tục bài đang làm')+' · '+new Date(r.created_at).toLocaleDateString('vi-VN'),()=>load(r.id))}
async function qc(){await leave();clear();const p=panel('Kiểm định audio và phụ đề');const rows=await rpc('qc_list');const form=add(p,'div','','listen-form');const es=add(form,'select');es.setAttribute('aria-label','Kỳ thi');for(const e of [...new Set(rows.map(x=>x.exam))]){const o=add(es,'option','Kỳ '+e);o.value=e}const status=add(form,'select');status.setAttribute('aria-label','Trạng thái');for(const [id,name]of [['pending','Chưa kiểm định'],['issue','Có vấn đề'],['verified','Đã xác minh'],['all','Tất cả']]){const o=add(status,'option',name);o.value=id}if(qcExam!==null&&[...es.options].some(o=>Number(o.value)===qcExam))es.value=String(qcExam);status.value=qcFilter;const grid=add(p,'div','','listen-grid');const render=()=>{qcExam=Number(es.value);qcFilter=status.value;grid.replaceChildren();for(const x of rows.filter(x=>x.exam===Number(es.value)&&(status.value==='all'||status.value===x.status)))tile(grid,'Câu '+x.questions.join('–'),x.status==='pending'?'Chờ nghe đối chiếu':x.status==='issue'?'Cần sửa':'Đã xác minh',()=>qcOne(x));if(!grid.children.length)add(grid,'p','Không có nhóm.');};es.onchange=status.onchange=render;render()}
async function qcOne(x){clear();back(root,qc);const p=panel('Kỳ '+x.exam+' · Câu '+x.questions.join('–'));const r=await rpc('qc_get',{exam:x.exam,group_id:x.group_id});add(p,'p','Nghe từ đầu đến cuối đoạn, so sánh lời nói và mốc cắt với phụ đề. Chỉ đánh dấu đạt khi đã kiểm tra thật.','listen-muted');add(p,'div',r.group.transcript_ko,'listen-transcript');const form=add(p,'div','','listen-form');const note=add(form,'textarea');note.placeholder='Ghi chú nếu lệch audio, phụ đề hoặc mốc cắt';note.maxLength=2000;note.value=x.note||'';button(form,'Đã nghe và khớp',async()=>{if(!confirm('Bạn xác nhận đã nghe đầy đủ đoạn và khớp phụ đề?'))return;await rpc('qc_mark',{exam:x.exam,group_id:x.group_id,status:'verified',note:note.value});await qc()},'listen-primary');button(form,'Báo cần sửa',async()=>{if(!note.value.trim())throw Error('Nhập mô tả lỗi.');await rpc('qc_mark',{exam:x.exam,group_id:x.group_id,status:'issue',note:note.value});await qc()});if(Number(r.group.questions[0])===1){const intro=add(p,'div','','listen-form');add(intro,'h3','Bỏ nhạc chờ câu 1');const a=document.createElement('audio');a.controls=true;a.preload='metadata';a.src=await media(r.audio);intro.append(a);const n=add(intro,'input');n.type='number';n.min='0';n.max=String(r.group.end_seconds);n.step='0.1';n.value=String(r.group.start_seconds);add(intro,'p','Tua đến lời đọc đề, tạm dừng rồi lấy mốc hiện tại.');button(intro,'Lấy mốc hiện tại',()=>{a.pause();n.value=String(Math.round(a.currentTime*10)/10)});button(intro,'Nghe thử từ mốc',async()=>{a.currentTime=Number(n.value);await a.play()});button(intro,'Lưu mốc bắt đầu',async()=>{a.pause();const v=Number(n.value);if(n.value===''||!Number.isFinite(v)||v<0||v>=Number(r.group.end_seconds))throw Error('Mốc không hợp lệ');if(!confirm('Lưu mốc '+v+' giây cho kỳ '+x.exam+'?'))return;const {error}=await supabase.rpc('huongiu_listening_intro_v1',{p_exam:x.exam,p_start:v});if(error)throw Error(error.message);await qcOne(x);message('Đã lưu mốc bắt đầu.')},'listen-primary');return}await clipPlayer({exam:x.exam,audio:r.audio,audio_group:r.group},'qc')}
function on(id,fn){$(id).onclick=async()=>{if(actionBusy)return;actionBusy=true;try{message('');await fn()}catch(e){fail(e)}finally{actionBusy=false}}}
on('listen-retry',connect);on('listen-catalog',home);on('listen-history',history);on('listen-qc',qc)
supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')lock()})
window.addEventListener('beforeunload',e=>{if(Object.keys(dirty).length){e.preventDefault();e.returnValue=''}})
mountMemberGate();connect().catch(fail)

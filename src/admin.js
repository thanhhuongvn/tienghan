import {downloadExcel} from './excel-export.js'
import '@fontsource-variable/noto-sans-kr'
import './admin.css'
import { supabase } from './supabase-client.js'

const $ = id => document.getElementById(id)
let codes = []
let busy = false
let authorized = false
let issued=[]
let selectedRows=[]
let batchMode=false
let quickFilter=""
let monitoringClass=""
const RECOVERY_URL='https://onthitopik.netlify.app/admin?reset=1'
const recoveryArrival=new URLSearchParams(location.search).get('reset')==='1'||new URLSearchParams(location.hash.slice(1)).get('type')==='recovery'
let recoveryUserId=null
let recoveryPending=recoveryArrival
let recoverySignal=null
let resetSentAt=0

const statusNames = {
  active: 'Đang hiệu lực',
  not_activated: 'Chưa kích hoạt',
  expired: 'Hết hạn',
  revoked: 'Đã thu hồi'
}

function message(text, error = false) {
  $('message').textContent = text
  $('message').classList.toggle('error', error)
}

function clearNewCode() {
  $('new-code').textContent = ''
  $('new-code-panel').hidden = true
}

function showLogin() {
  authorized = false
  if($('password-recovery-panel'))$('password-recovery-panel').hidden=true
  if($('change-password-panel'))$('change-password-panel').hidden=true
  clearPasswordFields()
  codes = []
  issued=[]
  selectedRows=[]
  quickFilter='';monitoringClass=''
  for(const id of ['monitor-overview','monitor-classes','monitor-alerts','monitor-leaders'])if($(id))$(id).replaceChildren()
  if($('monitor-scope'))$('monitor-scope').replaceChildren(new Option('Tất cả lớp',''))
  if($('issued-panel'))$('issued-panel').hidden=true
  if($('issued-output'))$('issued-output').textContent=''
  if($('issued-student'))$('issued-student').replaceChildren()
  if($('old-code-import'))$('old-code-import').value=''
  if($('list-export-status'))$('list-export-status').textContent=''
  $('code-list').replaceChildren()
  clearNewCode()
  $('dashboard').hidden = true
  $('login-panel').hidden = false
}

async function rpc(name, params = {}) {
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw error
  return data
}

function date(value) {
  return value
    ? new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})
    : '—'
}

function cell(row, value) {
  const td = document.createElement('td')
  td.textContent = value ?? '—'
  row.append(td)
  return td
}

function action(parent, title, callback, className = '') {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = title
  button.className = className
  button.addEventListener('click', callback)
  parent.append(button)
}

function render() {
  if (!authorized) return
  $('total').textContent = codes.length
  $('active').textContent =
    codes.filter(c => c.status === 'active').length
  $('pending').textContent =
    codes.filter(c => c.status === 'not_activated').length
  $('expired').textContent =
    codes.filter(c => c.status === 'expired').length
  $('revoked').textContent =
    codes.filter(c => c.status === 'revoked').length

  const now=Date.now()
  renderMonitor(now)
  const search=$('search').value.trim().toLowerCase()
  const filter=$('status-filter').value
  const klass=$('class-filter').value
  const list=$('code-list')
  list.replaceChildren()
  const seq=new Map()
  selectedRows=[...codes].sort((a,b)=>(a.class_code||'').localeCompare(b.class_code||'','vi')||String(a.student_label||'').localeCompare(String(b.student_label||''),'vi')).map(c=>{
    const k=c.class_code||'';const n=(seq.get(k)||0)+1;seq.set(k,n);return {...c,stt:n}
  }).filter(c=>String(c.student_label??'').toLowerCase().includes(search)&&(!filter||c.status===filter)&&(!klass||(klass==='__none__'?!c.class_code:c.class_code===klass))&&matchesQuick(c,quickFilter,now))
  $('quick-filter').value=quickFilter
  $('list-count').textContent='Hiển thị '+selectedRows.length+' / '+codes.length+' mã'
  for(const c of selectedRows){
    const row=document.createElement('tr')
    cell(row,c.class_code||'—')
    cell(row,c.stt)
    cell(row,c.student_label)
    renderCodeCell(row,c)
    cell(row,date(c.activated_at))
    cell(row,date(c.expires_at))
    cell(row,date(c.last_seen_at))
    cell(row,activityText(c))
    const dev=cell(row,String(c.registered_devices||0)+'/3')
    if(c.registered_devices>=3){dev.style.color='#b45309';dev.style.fontWeight='bold';dev.textContent+=' ⚠'}
    cell(row,statusNames[c.status]??c.status)
    const actions=cell(row,'')
    action(actions,'Sửa lớp/tên',()=>renameStudent(c),'secondary')
    if(c.status!=='revoked'){
      action(actions,'Gia hạn',()=>extend(c),'secondary')
      action(actions,'Thiết bị',()=>manageDevices(c),'secondary')
      if(c.status!=='expired')action(actions,'Cấp lại mã',()=>reissue(c),'secondary')
      action(actions,'Thu hồi',()=>revoke(c),'danger')
    }
    list.append(row)
  }
  if(!selectedRows.length){const row=document.createElement('tr');const td=cell(row,'Không có mã truy cập phù hợp.');td.colSpan=11;list.append(row)}
}

async function loadCodes() {
  const data=await rpc('huongiu_admin_students_v4')
  if(!Array.isArray(data))throw new Error('Invalid admin response')
  codes=data
  const f=$('class-filter'),old=f.value
  f.replaceChildren(new Option('Tất cả lớp',''),new Option('Chưa có lớp','__none__'))
  for(const cl of [...new Set(codes.map(c=>c.class_code).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'vi')))f.append(new Option(cl,cl))
  f.value=[...f.options].some(o=>o.value===old)?old:''
  if(monitoringClass&&!classMatchesAny(monitoringClass))monitoringClass=''
  authorized = true
  $('login-panel').hidden = true
  $('dashboard').hidden = false
  render()
}

async function run(task) {
  if (busy) return
  busy = true
  const buttons = [...document.querySelectorAll('button')]
  buttons.forEach(b => b.disabled = true)
  try {
    await task()
  } catch (error) {
    message('Thao tác thất bại. Hãy kiểm tra quyền hoặc kết nối.', true)
    console.error('Admin operation failed:', error.code ?? 'ERROR')
    if (/access denied|permission denied|jwt|not authenticated/i
      .test(error.message ?? '')) {
      showLogin()
      await supabase.auth.signOut()
    }
  } finally {
    busy = false
    buttons.forEach(b => b.disabled = false)
  }
}

// Management controls are mounted into the current Admin HTML; no root HTML replacement.
function node(tag,text='',props={}){const e=document.createElement(tag);e.textContent=text;Object.assign(e,props);return e}
function appendInput(parent,id,label,max=40){
 const l=node('label',label),v=node('input','',{id,maxLength:max});l.append(v);parent.append(l);return v
}
function showIssued(rows){
 issued.push(...rows)
 $('issued-panel').hidden=false
 $('issued-count').textContent='Đã nhận '+issued.length+' mã gốc trong phiên này. Tải Excel trước khi đóng trang.'
 if(rows.length===1){$('new-code').textContent=rows[0].access_code;$('new-code-panel').hidden=false}
 const picker=$('issued-student');if(picker){picker.replaceChildren(...issued.map((c,i)=>new Option(c.class_code+' · '+c.student_label,String(i))));picker.value=String(issued.length-1)}
 const out=$('issued-output');out.textContent=issued.map(c=>[c.class_code,c.student_label,c.access_code].join(' · ')).join('\n')
}
function exportIssued(){
 if(!issued.length)return
 const counts=new Map()
 const rows=issued.map(c=>{const k=c.class_code||'';const n=(counts.get(k)||0)+1;counts.set(k,n);return[k,n,c.student_label,c.access_code,c.duration_months+' tháng',studentMessage(c)]})
 downloadExcel([['Mã lớp','STT','Họ tên','Mã truy cập đầy đủ','Thời hạn','Tin nhắn gửi học viên'],...rows],'HUONGIU_MA_TRUY_CAP_MOI.xlsx')
}
// Recover existing codes without issuing or modifying any student account.
async function exportSavedClass(klass,sourceRows=null,statusElement=null){
 if(!authorized||busy||batchMode)return
 const report=(text,error=false)=>{
  message(text,error);
  if(statusElement){statusElement.textContent=text;statusElement.classList.toggle('error',error)}
 }
 if(!klass||klass==='__none__'){report('Chọn mã lớp cụ thể trước khi tải mã đầy đủ.',true);return}
 const source=sourceRows===null?codes:sourceRows
 const eligible=source.filter(c=>c.class_code===klass&&(c.status==='active'||c.status==='not_activated'))
 const available=eligible.filter(c=>c.code_saved===true)
 const missing=eligible.length-available.length
 if(!available.length){report('Không có mã hiệu lực/chưa kích hoạt đã lưu trong phạm vi chọn. Mã cũ chưa lưu cần đối chiếu Excel gốc.',true);return}
 if(available.length>150){report('Chọn bộ lọc nhỏ hơn (tối đa 150 mã mỗi lần).',true);return}
 if(!confirm('Tải Excel chứa '+available.length+' mã truy cập đầy đủ của lớp '+klass+'?'+(missing?' Có '+missing+' mã chưa lưu, không có trong file.':'')+' Chỉ lưu file ở nơi riêng tư; không chia sẻ cả danh sách cho học viên.'))return
 const ordered=[...available].sort((a,b)=>String(a.student_label||'').localeCompare(String(b.student_label||''),'vi')||String(a.id).localeCompare(String(b.id)))
 await run(async()=>{
  const recovered=[]
  try{
   for(const c of ordered){
    if(!authorized)throw Error('Phiên Admin đã kết thúc.')
    const r=await rpc('huongiu_admin_reveal_code_v4',{p_code_id:c.id})
    if(!authorized||!r?.access_code)throw Error('Không thể lấy một mã đã lưu.')
    recovered.push({...c,access_code:r.access_code})
    report('Đang lấy mã đã cấp: '+recovered.length+'/'+ordered.length+'…')
   }
   const rows=recovered.map((c,i)=>[c.class_code,i+1,c.student_label,c.access_code,c.duration_months+' tháng',studentMessage(c)])
   downloadExcel([['Mã lớp','STT','Họ tên','Mã truy cập đầy đủ','Thời hạn','Tin nhắn gửi học viên'],...rows],'HUONGIU_MA_TRUY_CAP_'+klass.replace(/[^a-zA-Z0-9_-]/g,'_')+'.xlsx')
   report('Đã chuẩn bị Excel '+rows.length+' mã của lớp '+klass+'.'+(missing?' Bỏ qua '+missing+' mã chưa lưu.':''))
  }catch(e){
   report('Chưa xuất Excel vì không lấy được đủ mã. Hãy làm mới danh sách rồi thử lại. Không có mã nào bị thay đổi.',true)
   throw e
  }finally{recovered.length=0}
 })
}
function exportManage(){
 downloadExcel([['Mã lớp','STT','Họ tên','Mã truy cập (che)','Ngày kích hoạt','Ngày hết hạn','Lần truy cập gần nhất','Hoạt động 7 ngày','Thiết bị đăng ký','Trạng thái'],...selectedRows.map(c=>[c.class_code,c.stt,c.student_label,c.code_hint?'••••'+c.code_hint:'',date(c.activated_at),date(c.expires_at),date(c.last_seen_at),activityText(c),String(c.registered_devices||0)+'/3',statusNames[c.status]||c.status])],'HUONGIU_DANH_SACH_HOC_VIEN.xlsx')
}
// Class dashboard: derived entirely from the existing authorized student list.
const DAY_MS=86400000
const quickOptions=[
 ['','Tất cả hoạt động'],
 ['studied','Có hoạt động 7 ngày'],
 ['regular','Hoạt động 5–7 ngày'],
 ['pending','Chưa kích hoạt'],
 ['inactive7','Không truy cập ≥ 7 ngày'],
 ['inactive3','Không truy cập 3–6 ngày'],
 ['expiring','Hết hạn trong 7 ngày'],
 ['device3','Đủ 3 thiết bị']
]
function activityDays(c){return Math.max(0,Math.min(7,Number(c.activity_days_7d)||0))}
function activityText(c){const days=activityDays(c);return days?days+' ngày'+(c.modules_7d?.length?' · '+c.modules_7d.join(', '):''):'Chưa ghi nhận'}
function timestamp(v){const t=v?Date.parse(v):NaN;return Number.isFinite(t)?t:null}
function inactiveDays(c,now){
 const times=[timestamp(c.last_seen_at),timestamp(c.activated_at)].filter(t=>t!==null)
 return times.length?Math.max(0,Math.floor((now-Math.max(...times))/DAY_MS)):null
}
function matchesQuick(c,key,now){
 if(!key)return true
 if(key==='pending')return c.status==='not_activated'
 if(c.status!=='active')return false
 const days=inactiveDays(c,now),expires=timestamp(c.expires_at)
 switch(key){
  case 'studied':return activityDays(c)>0
  case 'regular':return activityDays(c)>=5
  case 'inactive7':return days!==null&&days>=7
  case 'inactive3':return days!==null&&days>=3&&days<7
  case 'expiring':return expires!==null&&expires>now&&expires<=now+7*DAY_MS
  case 'device3':return Number(c.registered_devices)>=3
  default:return false
 }
}
function classMatches(c,k){return !k||(k==='__none__'?!c.class_code:c.class_code===k)}
function classMatchesAny(k){return codes.some(c=>classMatches(c,k))}
function summarized(rows,now){
 return {total:rows.length,active:rows.filter(c=>c.status==='active').length,pending:rows.filter(c=>c.status==='not_activated').length,expired:rows.filter(c=>c.status==='expired').length,revoked:rows.filter(c=>c.status==='revoked').length,studied:rows.filter(c=>matchesQuick(c,'studied',now)).length}
}
function rankStudents(rows,now){
 return rows.filter(c=>matchesQuick(c,'studied',now)).sort((a,b)=>activityDays(b)-activityDays(a)||(timestamp(b.last_seen_at)||0)-(timestamp(a.last_seen_at)||0)||String(a.student_label||'').localeCompare(String(b.student_label||''),'vi')).slice(0,10)
}
function jumpToList(k='',quick='',status=''){
 if(!authorized||busy)return
 $('class-filter').value=k
 $('status-filter').value=status
 $('search').value=''
 quickFilter=quick
 render()
 $('student-list-panel').scrollIntoView({behavior:'smooth',block:'start'})
}
function monitorButton(title,value,sub,callback,tone=''){
 const b=node('button','',{type:'button',className:'monitor-metric '+tone})
 b.append(node('span',title,{className:'metric-label'}),node('strong',String(value)),node('small',sub))
 b.onclick=callback
 return b
}
function renderMonitor(now){
 const root=$('class-monitor')
 if(!root)return
 // Only redraw the scope selector when its choices actually change.
 const scope=$('monitor-scope')
 const classKeys=[...new Set(codes.map(c=>c.class_code||'__none__'))].sort((a,b)=>a==='__none__'?1:b==='__none__'?-1:a.localeCompare(b,'vi'))
 const desired=['',...classKeys]
 if(JSON.stringify([...scope.options].map(o=>o.value))!==JSON.stringify(desired)){
  scope.replaceChildren(...desired.map(k=>new Option(k==='__none__'?'Chưa có lớp':k||'Tất cả lớp',k)))
 }
 scope.value=monitoringClass
 const rows=codes.filter(c=>classMatches(c,monitoringClass))
 const overall=summarized(rows,now)
 const overview=$('monitor-overview');overview.replaceChildren(
  monitorButton('Mã đang hiệu lực',overall.active,'Có thể truy cập',()=>jumpToList(monitoringClass,'','active'),'valid'),
  monitorButton('Hoạt động 7 ngày',overall.studied,'Có ghi nhận truy cập',()=>jumpToList(monitoringClass,'studied'),'positive'),
  monitorButton('Hoạt động 5–7 ngày',rows.filter(c=>matchesQuick(c,'regular',now)).length,'Học đều trong 7 ngày',()=>jumpToList(monitoringClass,'regular'),'positive')
 )
 const cardGrid=$('monitor-classes')
 cardGrid.replaceChildren()
 for(const key of classKeys.filter(k=>!monitoringClass||monitoringClass===k)){
  const items=codes.filter(c=>classMatches(c,key)),m=summarized(items,now)
  const card=node('button','',{className:'monitor-class-card',type:'button'})
  const h=node('div','',{className:'class-card-heading'})
  h.append(node('strong',key==='__none__'?'Chưa có lớp':key),node('span',m.total+' mã ›'))
  const line=node('div','',{className:'class-card-number'});line.append(node('strong',String(m.studied)),node('span',' / '+m.active+' mã hiệu lực có hoạt động 7 ngày'))
  const bar=node('div','',{className:'class-progress'}),fill=node('span');fill.style.width=(m.active?100*m.studied/m.active:0)+'%';bar.append(fill)
  const detail=node('div','',{className:'class-card-meta'});detail.append(node('span',m.pending+' chưa kích hoạt'),node('span',m.expired+' hết hạn'),node('span',m.revoked+' thu hồi'))
  card.append(h,line,bar,detail);card.onclick=()=>jumpToList(key)
  cardGrid.append(card)
 }
 if(!cardGrid.children.length)cardGrid.append(node('p','Chưa có lớp hoặc mã truy cập.'))
 const alerts=$('monitor-alerts');alerts.replaceChildren()
 for(const [key,title] of [['pending','Chưa kích hoạt'],['inactive7','Vắng từ 7 ngày'],['inactive3','Vắng 3–6 ngày'],['expiring','Sắp hết hạn (7 ngày)'],['device3','Đủ 3 thiết bị']]){
  const n=rows.filter(c=>matchesQuick(c,key,now)).length
  const b=node('button','',{type:'button',className:'monitor-alert'+(n&&key!=='device3'?' needs-attention':'')})
  b.append(node('span',title),node('strong',String(n)),node('span','›',{className:'monitor-chevron'}))
  b.onclick=()=>jumpToList(monitoringClass,key);alerts.append(b)
 }
 const leaders=$('monitor-leaders');leaders.replaceChildren()
 const ranked=rankStudents(rows,now)
 ranked.forEach((c,i)=>{
  const row=node('li','',{className:'monitor-leader'}),name=node('div','',{className:'leader-name'})
  name.append(node('strong',String(c.student_label||'Chưa có tên')),node('small',(c.class_code||'Chưa có lớp')+' · '+(c.modules_7d?.length?c.modules_7d.join(', '):'Có hoạt động')))
  const days=node('div','',{className:'leader-days'}),dots=node('div','',{className:'leader-dots'})
  for(let j=0;j<7;j++)dots.append(node('span','',{className:j<activityDays(c)?'filled':''}))
  dots.setAttribute('aria-hidden','true');days.append(node('strong',activityDays(c)+'/7 ngày'),dots)
  row.append(node('span',String(i+1),{className:'leader-rank'}),name,days);leaders.append(row)
 })
 if(!ranked.length)leaders.append(node('li','Chưa ghi nhận hoạt động trong 7 ngày.',{className:'monitor-empty'}))
}
function mountMonitor(){
 const issue=$('create-form').closest('.panel'),list=$('code-list').closest('.panel')
 list.id='student-list-panel'
 const oldStats=$('total').closest('.stats');oldStats.hidden=true
 const activeOption=[...$('status-filter').options].find(o=>o.value==='active')
 if(activeOption)activeOption.textContent='Đang hiệu lực'
 const root=node('section','',{className:'panel class-monitor',id:'class-monitor'})
 const heading=node('div','',{className:'monitor-header'})
 const titles=node('div');titles.append(node('h2','학습 현황 · Theo dõi học viên'),node('p','Hoạt động trong 7 ngày gần nhất · Bấm số liệu để lọc danh sách'))
 const scopeLabel=node('label','Phạm vi theo dõi'),scope=node('select','',{id:'monitor-scope'});scope.append(new Option('Tất cả lớp',''));scopeLabel.append(scope);scope.onchange=()=>{monitoringClass=scope.value;renderMonitor(Date.now())}
 heading.append(titles,scopeLabel)
 const overview=node('div','',{id:'monitor-overview',className:'monitor-overview'})
 const classes=node('div','',{id:'monitor-classes',className:'monitor-class-grid'})
 const lower=node('div','',{className:'monitor-lower'})
 const reminders=node('section','',{className:'monitor-subpanel'});reminders.append(node('h3','Cần theo dõi & nhắc nhở'),node('div','',{id:'monitor-alerts'}))
 const leaders=node('section','',{className:'monitor-subpanel'});leaders.append(node('h3','Top 10 · Hoạt động đều'),node('ol','',{id:'monitor-leaders'}))
 lower.append(reminders,leaders)
 root.append(heading,overview,node('h3','Tổng quan theo lớp'),classes,lower,node('p','Thống kê theo ngày có ghi nhận truy cập, không phải thời lượng học hay số bài đã hoàn thành. Các nhóm nhắc nhở có thể trùng nhau.',{className:'monitor-note'}))
 issue.after(root)
 const quick=node('select','',{id:'quick-filter'});quick.setAttribute('aria-label','Lọc hoạt động học viên')
 quick.append(...quickOptions.map(([k,v])=>new Option(v,k)))
 quick.onchange=()=>{quickFilter=quick.value;render()}
 $('status-filter').after(quick)
 const reset=node('button','Xóa bộ lọc',{type:'button',className:'secondary'});reset.onclick=()=>{ $('search').value='';$('class-filter').value='';$('status-filter').value='';quickFilter='';render()}
 $('refresh').parentElement.append(reset)
 $('refresh').parentElement.after(node('p','',{id:'list-count',className:'list-count'}))
 $('class-filter').setAttribute('aria-label','Lọc mã lớp')
 // Existing issue actions, including the vault and batch creation, remain unchanged.
 issue.classList.add('issue-panel')
}

// Password management uses only the supported Supabase Auth client.
function cleanRecoveryUrl(){
 const url=new URL(location.href);url.searchParams.delete('reset');url.searchParams.delete('code');url.hash=''
 history.replaceState(history.state,'',url.pathname+url.search)
}
function clearPasswordFields(){
 for(const id of ['password','change-current','change-new','change-confirm','recovery-new','recovery-confirm']){
  const input=$(id);if(!input)continue
  input.value='';input.type='password'
  const toggle=$(id+'-toggle');if(toggle){toggle.textContent='Hiện';toggle.setAttribute('aria-pressed','false')}
 }
}
function addPasswordToggle(input){
 const wrapper=node('div','',{className:'admin-password-input'})
 input.before(wrapper);wrapper.append(input)
 const button=node('button','Hiện',{type:'button',id:input.id+'-toggle',className:'secondary admin-password-toggle'})
 button.setAttribute('aria-controls',input.id);button.setAttribute('aria-pressed','false')
 button.onclick=()=>{const visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'Ẩn':'Hiện';button.setAttribute('aria-pressed',String(visible))}
 wrapper.append(button)
}
function passwordField(form,id,label,autocomplete){
 const l=node('label',label),input=node('input','',{id,type:'password',required:true,autocomplete})
 input.minLength=autocomplete==='new-password'?12:1;input.maxLength=72;l.append(input);form.append(l);addPasswordToggle(input)
 return input
}
function passwordError(box,text){box.textContent=text;box.classList.toggle('error',Boolean(text))}
function validNewPassword(p,confirmation,current=''){
 if(p!==confirmation)return 'Hai mật khẩu mới không khớp.'
 if(p===current)return 'Hãy chọn mật khẩu mới khác mật khẩu cũ.'
 if(p.length<12||new TextEncoder().encode(p).length>72||!/[a-z]/.test(p)||!/[A-Z]/.test(p)||!/[0-9]/.test(p)||!/[!@#$%^&*()_+=[\]{};:\x27"\\|<>?,.\/~-]/.test(p))return 'Mật khẩu cần từ 12 ký tự, tối đa 72 byte, có chữ hoa, chữ thường, số và ký tự đặc biệt.'
 return ''
}
function mountPasswordManagement(){
 const login=$('login-form'),loginPanel=$('login-panel')
 addPasswordToggle($('password'))
 const forgot=node('button','Quên mật khẩu?',{type:'button',className:'secondary admin-forgot-password'})
 const forgotStatus=node('p','',{className:'admin-password-note'});forgotStatus.setAttribute('role','status')
 login.append(forgot,forgotStatus)
 forgot.onclick=()=>{
  if(busy||recoveryUserId)return
  const email=$('email');if(!email.reportValidity())return
  if(Date.now()-resetSentAt<60000){passwordError(forgotStatus,'Vui lòng chờ ít nhất 60 giây trước khi gửi lại.');return}
  if(!confirm('Gửi email đặt lại mật khẩu tới '+email.value.trim()+'?'))return
  resetSentAt=Date.now()
  const target=email.value.trim()
  void run(async()=>{
   passwordError(forgotStatus,'')
   const {error}=await supabase.auth.resetPasswordForEmail(target,{redirectTo:RECOVERY_URL})
   if(error){passwordError(forgotStatus,'Chưa gửi được email. Kiểm tra cấu hình gửi email Supabase hoặc thử lại sau.');return}
   forgotStatus.textContent='Nếu tài khoản hợp lệ, email khôi phục sẽ được gửi. Hãy kiểm tra Hộp thư đến và Spam.'
  })
 }
 const recovery=node('section','',{id:'password-recovery-panel',className:'panel admin-password-panel',hidden:true})
 recovery.append(node('h2','Đặt lại mật khẩu Admin'),node('p','Nhập mật khẩu mới. Tối thiểu 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.',{className:'admin-password-note'}))
 const resetForm=node('form');const resetNew=passwordField(resetForm,'recovery-new','Mật khẩu mới','new-password'),resetConfirm=passwordField(resetForm,'recovery-confirm','Xác nhận mật khẩu mới','new-password')
 const resetStatus=node('p','',{className:'admin-password-note'});resetStatus.setAttribute('role','status')
 const cancel=node('button','Hủy và về đăng nhập',{type:'button',className:'secondary'})
 resetForm.append(node('button','Đặt lại mật khẩu',{type:'submit'}),cancel,resetStatus);recovery.append(resetForm);loginPanel.after(recovery)
 cancel.onclick=()=>{if(busy)return;void run(async()=>{recoveryPending=false;recoveryUserId=null;showLogin();cleanRecoveryUrl();await supabase.auth.signOut({scope:'local'});message('Đã hủy đặt lại mật khẩu.')})}
 resetForm.onsubmit=e=>{
  e.preventDefault()
  if(busy||!recoveryUserId)return
  const password=resetNew.value,err=validNewPassword(password,resetConfirm.value)
  if(err){passwordError(resetStatus,err);return}
  const expected=recoveryUserId
  void run(async()=>{
   try{
    const {data,error}=await supabase.auth.getUser()
    if(error||data.user?.id!==expected||recoveryUserId!==expected){passwordError(resetStatus,'Phiên khôi phục không hợp lệ. Hãy yêu cầu email mới.');return}
    // Reuse the existing server-side Admin gate; do not render student data.
    const check=await rpc('huongiu_admin_students_v4')
    if(!Array.isArray(check)||recoveryUserId!==expected){passwordError(resetStatus,'Không xác minh được quyền Admin.');return}
    const updated=await supabase.auth.updateUser({password})
    if(updated.error){passwordError(resetStatus,'Không đặt được mật khẩu. Kiểm tra yêu cầu bảo mật hoặc xin email khôi phục mới.');return}
    recoveryPending=false;recoveryUserId=null;cleanRecoveryUrl();showLogin()
    const signedOut=await supabase.auth.signOut({scope:'global'})
    message(signedOut.error?'Đã đổi mật khẩu, nhưng chưa xác nhận đăng xuất tất cả phiên. Hãy đăng nhập lại nếu cần.':'Đã đặt mật khẩu mới. Đăng nhập bằng mật khẩu mới nhé.',Boolean(signedOut.error))
   }catch{passwordError(resetStatus,'Không xác minh được tài khoản Admin hoặc kết nối đã gián đoạn. Thử lại sau.')}
   finally{clearPasswordFields()}
  })
 }
 const change=node('section','',{id:'change-password-panel',className:'panel admin-password-panel',hidden:true})
 change.append(node('h2','Đổi mật khẩu Admin'),node('p','Sau khi đổi, bạn sẽ đăng xuất. Hãy lưu Excel mã vừa cấp trước khi đổi mật khẩu.',{className:'admin-password-note'}))
 const changeForm=node('form'),current=passwordField(changeForm,'change-current','Mật khẩu hiện tại','current-password'),newPass=passwordField(changeForm,'change-new','Mật khẩu mới','new-password'),confirmation=passwordField(changeForm,'change-confirm','Xác nhận mật khẩu mới','new-password')
 const changeStatus=node('p','',{className:'admin-password-note'});changeStatus.setAttribute('role','status')
 const close=node('button','Hủy',{type:'button',className:'secondary'});close.onclick=()=>{clearPasswordFields();change.hidden=true;passwordError(changeStatus,'')}
 changeForm.append(node('button','Lưu mật khẩu mới',{type:'submit'}),close,changeStatus);change.append(changeForm)
 const logout=$('logout'),toolbar=logout.parentElement,actions=node('div','',{className:'admin-account-actions'})
 logout.before(actions);actions.append(logout)
 const changeButton=node('button','Đổi mật khẩu',{type:'button',className:'secondary'});actions.prepend(changeButton)
 toolbar.after(change)
 changeButton.onclick=()=>{if(!authorized||busy||recoveryUserId)return;clearPasswordFields();passwordError(changeStatus,'');change.hidden=false;change.scrollIntoView({behavior:'smooth',block:'start'});current.focus()}
 changeForm.onsubmit=e=>{
  e.preventDefault()
  if(!authorized||busy||recoveryUserId)return
  const old=current.value,password=newPass.value,err=validNewPassword(password,confirmation.value,old)
  if(err){passwordError(changeStatus,err);return}
  if(issued.length&&!confirm('Bạn đã lưu Excel các mã vừa cấp chưa? Đổi mật khẩu sẽ đăng xuất.'))return
  void run(async()=>{
   try{
    const {data,error}=await supabase.auth.getUser()
    if(error||!data.user?.email||!authorized){passwordError(changeStatus,'Phiên Admin không hợp lệ. Hãy đăng nhập lại.');return}
    const verified=await supabase.auth.signInWithPassword({email:data.user.email,password:old})
    if(verified.error||verified.data.user?.id!==data.user.id||!authorized){passwordError(changeStatus,'Mật khẩu hiện tại không đúng hoặc chưa xác minh được.');return}
    const updated=await supabase.auth.updateUser({password,current_password:old})
    if(updated.error){passwordError(changeStatus,'Không đổi được mật khẩu. Kiểm tra yêu cầu bảo mật hoặc thử lại.');return}
    showLogin()
    const signedOut=await supabase.auth.signOut({scope:'global'})
    message(signedOut.error?'Đã đổi mật khẩu, nhưng chưa xác nhận đăng xuất tất cả phiên. Hãy đăng nhập lại nếu cần.':'Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.',Boolean(signedOut.error))
   }catch{passwordError(changeStatus,'Không xác minh được kết nối. Hãy thử lại.')}
   finally{clearPasswordFields()}
  })
 }
}

function mountManagement(){
 const form=$('create-form')
 const l=node('label','Mã lớp'),input=node('input','',{id:'class-code',maxLength:40,placeholder:'VD: TOPIK4-A'});l.append(input);form.prepend(l)
 const filters=$('status-filter').parentElement,klass=node('select','',{id:'class-filter'});klass.append(new Option('Tất cả lớp',''));filters.prepend(klass);klass.onchange=render
 const exp=node('button','Xuất Excel danh sách',{type:'button',className:'secondary'});exp.onclick=exportManage;filters.append(exp);const expFull=node('button','Tải Excel mã đầy đủ',{type:'button',className:'secondary'});expFull.onclick=()=>exportSavedClass(klass.value,[...selectedRows],$('list-export-status'));filters.append(expFull);filters.after(node('p','',{id:'list-export-status',className:'list-count'}));const ext=node('button','Gia hạn cả lớp',{type:'button',className:'secondary'});ext.onclick=extendClass;filters.append(ext)
 const head=$('code-list').closest('table').querySelector('thead tr')
 head.replaceChildren(...['Mã lớp','STT','Họ tên','Mã truy cập','Kích hoạt','Hết hạn','Lần truy cập cuối','Hoạt động 7 ngày','Thiết bị đăng ký','Trạng thái','Thao tác'].map(t=>node('th',t)))
 const details=node('details');details.append(node('summary','Cấp mã hàng loạt (tối đa 150 học viên)'))
 const batchClass=appendInput(details,'batch-class','Mã lớp mặc định')
 const names=node('textarea','',{id:'batch-names',rows:9,placeholder:'Mỗi dòng: họ tên\nHoặc dán 2 cột: mã lớp [Tab] họ tên'});names.style.width='100%';details.append(names)
 const dur=node('select','',{id:'batch-months'});for(const n of [1,3,6,12])dur.append(new Option(n+' tháng',n));dur.value='3';details.append(dur)
 const btn=node('button','Tạo mã hàng loạt',{type:'button'});details.append(btn)
 const p=node('p','Chưa tạo mã. Mỗi nhóm 10 người được xử lý riêng để tránh quá tải.');p.setAttribute('role','status');details.append(p)
 const restoreBtn=node('button','Tải lại Excel mã đầy đủ của lớp này',{type:'button',className:'secondary'});restoreBtn.onclick=()=>{const k=batchClass.value.trim();const actual=codes.find(c=>(c.class_code||'').toLowerCase()===k.toLowerCase())?.class_code;exportSavedClass(actual||k,null,p)};details.append(restoreBtn)
 const issuedPanel=node('div','',{id:'issued-panel',hidden:true});issuedPanel.append(node('p','',{id:'issued-count'}))
 const expNew=node('button','Tải Excel mã đầy đủ',{type:'button'});expNew.onclick=exportIssued
 const clear=node('button','Đã lưu Excel, ẩn danh sách mã',{type:'button',className:'secondary'});clear.onclick=()=>{if(confirm('Bạn đã lưu file Excel mã gốc chưa?')){issued=[];$('issued-panel').hidden=true;$('issued-output').textContent='';clearNewCode()}}
 const pick=node('select','',{id:'issued-student'}),copyMsg=node('button','Sao chép tin nhắn',{type:'button',className:'secondary'});copyMsg.onclick=async()=>{const c=issued[Number(pick.value)];if(!c)return;try{await navigator.clipboard.writeText(studentMessage(c));message('Đã sao chép tin nhắn.')}catch{message('Không thể sao chép. Dùng cột tin nhắn trong Excel.',true)}};issuedPanel.append(expNew,pick,copyMsg,clear,node('pre','',{id:'issued-output'}));issuedPanel.querySelector('pre').style.whiteSpace='pre-wrap';
 const recover=node('details');recover.append(node('summary','Lưu lại mã cũ từ Excel'));
 recover.append(node('p','Chỉ copy cột mã truy cập đầy đủ, mỗi mã một dòng. Hệ thống đối chiếu mã đang có, không cấp mã mới hoặc thay đổi thời hạn.'));
 const oldCodes=node('textarea','',{id:'old-code-import',rows:5,placeholder:'Dán cột mã gốc từ Excel (tối đa 300 mã/lần)',autocomplete:'off',spellcheck:false});
 oldCodes.style.width='100%';const saveOld=node('button','Lưu mã cũ an toàn',{type:'button',className:'secondary'});
 recover.append(oldCodes,saveOld);
 saveOld.onclick=()=>{if(!authorized||busy)return;const rows=[...new Set(oldCodes.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];
 if(!rows.length||rows.length>300||rows.some(v=>v.length>100||v.includes('\t'))){message('Chỉ dán một cột mã, tối đa 300 dòng.',true);return}
 if(!confirm('Đối chiếu và lưu '+rows.length+' mã đã cấp? Không thay đổi mã hay thời hạn.'))return;
 void run(async()=>{const result=await rpc('huongiu_admin_import_codes_v4',{p_codes:rows});oldCodes.value='';await loadCodes();message('Đã lưu '+result.saved+' mã khớp; bỏ qua '+result.skipped+' mã không khớp/đã thu hồi.')})};
 form.after(details,issuedPanel,recover)
 btn.onclick=async()=>{
  if(!authorized||busy||batchMode)return
  const rows=names.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(line=>{
    const parts=line.split(/\t|\|/);return {class_code:parts.length>1?parts[0].trim():batchClass.value.trim(),name:parts.length>1?parts.slice(1).join(' ').trim():line}
  })
  if(!rows.length||rows.length>150||rows.some(r=>!r.name||r.name.length>120||r.class_code.length>40)){p.textContent='Nhập từ 1 đến 150 học viên và mã lớp hợp lệ.';message(p.textContent,true);return}
  const k=r=>r.class_code.toLowerCase()+'|'+r.name.toLowerCase()
  if(new Set(rows.map(k)).size!==rows.length||rows.some(r=>codes.some(c=>c.status!=='revoked'&&k({class_code:c.class_code||'',name:c.student_label||''})===k(r)))){p.textContent='Có học viên trùng tên trong cùng lớp. Nếu đã cấp mã, bấm Tải lại Excel mã đầy đủ của lớp này.';message(p.textContent,true);return}
  if(!confirm('Tạo '+rows.length+' mã? Mã được lưu mã hóa để Admin xem lại. Bạn vẫn nên tải Excel dự phòng.'))return
  batchMode=true
  await run(async()=>{
   let done=0
   try{
    for(let i=0;i<rows.length;i+=10){
     const group=rows.slice(i,i+10)
     const result=await rpc('huongiu_admin_batch_v4',{p_students:group,p_months:Number(dur.value)})
     if(!Array.isArray(result)||result.length!==group.length||result.some(c=>!c.access_code))throw new Error('INVALID_BATCH_RESPONSE')
     showIssued(result);done+=result.length;p.textContent='Đã tạo và nhận '+done+'/'+rows.length+' mã'
    }
    names.value='';await loadCodes();message('Đã tạo đủ mã; hãy tải Excel mã đầy đủ ngay.');p.textContent='Đã tạo '+done+'/'+rows.length+' mã. Bấm Tải Excel mã đầy đủ ngay bên dưới.';if(!$('issued-panel').hidden)$('issued-panel').scrollIntoView({behavior:'smooth',block:'center'})
   }catch(e){
    p.textContent='Đã nhận '+done+'/'+rows.length+' mã. Dừng tại lô lỗi (không tự thử lại). Tải Excel mã đã nhận; làm mới danh sách rồi kiểm tra lô tiếp theo.'
    message('Lỗi tạo lô: '+(e.message||'Không kết nối được'),true)
    try{await loadCodes()}catch{}
   }
  })
  batchMode=false
 }
 window.addEventListener('beforeunload',e=>{if(issued.length){e.preventDefault();e.returnValue=''}})
}
mountManagement()
mountMonitor()
mountPasswordManagement()

$('login-form').addEventListener('submit', event => {
  event.preventDefault()
  if(recoveryUserId)return
  run(async () => {
    const { error } = await supabase.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value
    })
    clearPasswordFields()
    if (error) {
      message('Email hoặc mật khẩu không hợp lệ, hoặc không thể kết nối.', true)
      return
    }
    try {
      await loadCodes()
      message('Đăng nhập Admin thành công.')
    } catch (error) {
      showLogin()
      await supabase.auth.signOut()
      message('Không xác minh được quyền Admin. Hãy thử lại.', true)
    }
  })
})

$('logout').addEventListener('click', () => run(async () => {
  if(issued.length&&!confirm('Bạn đã lưu Excel mã đầy đủ chưa? Đăng xuất sẽ ẩn các mã vừa tạo.'))return
  showLogin()
  const { error } = await supabase.auth.signOut()
  if (error) throw error
  message('Đã đăng xuất.')
}))

$('create-form').addEventListener('submit', event => {
  event.preventDefault()
  if (!authorized) return
  run(async () => {
    const student = $('student').value.trim()
    if (!student) return
    clearNewCode()
    const data=await rpc('huongiu_admin_batch_v4',{p_students:[{name:student,class_code:$('class-code').value.trim()}],p_months:Number($('duration').value)})
    if(!data?.[0]?.access_code)throw new Error('Invalid code response')
    showIssued(data)
    $('student').value=''
    message('Đã tạo và lưu mã mã hóa. Có thể xem lại trong danh sách.')
    await loadCodes()
  })
})

async function renameStudent(code){
 if(!authorized||busy)return
 const name=prompt('Họ tên đầy đủ:',code.student_label||'');if(name===null)return
 const klass=prompt('Mã lớp:',code.class_code||'');if(klass===null)return
 if(!name.trim()){message('Cần nhập họ tên.',true);return}
 await run(async()=>{await rpc('huongiu_admin_profile_v2',{p_code_id:code.id,p_name:name.trim(),p_class:klass.trim()});await loadCodes();message('Đã cập nhật lớp và tên.')})
}
async function reissue(code){
 if(!authorized||busy||!confirm('Cấp lại mã cho '+code.student_label+'? Mã cũ và phiên đăng nhập cũ sẽ bị vô hiệu. Lịch sử, thời hạn giữ nguyên.'))return
 await run(async()=>{const result=await rpc('huongiu_admin_reissue_v4',{p_code_id:code.id});showIssued([result]);await loadCodes();message('Đã cấp mã mới. Hãy lưu và gửi cho học viên.')})
}

async function extend(code) {
  if (!authorized || busy) return
  const input = prompt('Nhập số tháng gia hạn (1–12):', '3')
  if (input === null) return
  const months = Number(input)
  if (!Number.isInteger(months) || months < 1 || months > 12) {
    message('Số tháng phải là số nguyên từ 1 đến 12.', true)
    return
  }
  await run(async () => {
    await rpc('extend_access_code', {
      p_code_id: code.id,
      p_extra_months: months
    })
    await loadCodes()
    message('Gia hạn thành công.')
  })
}

async function revoke(code) {
  if (!authorized || busy) return
  if (!confirm('Thu hồi mã của ' + code.student_label + '?')) return
  await run(async () => {
    await rpc('revoke_access_code', { p_code_id: code.id })
    await loadCodes()
    message('Đã thu hồi mã truy cập.')
  })
}

$('copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('new-code').textContent)
    message('Đã sao chép mã.')
  } catch {
    message('Không thể sao chép tự động. Hãy chọn và sao chép mã.', true)
  }
})

$('hide-code').addEventListener('click', clearNewCode)
$('search').addEventListener('input', render)
$('status-filter').addEventListener('change', render)
$('refresh').addEventListener('click', () => run(loadCodes))

// Recovery may only be entered after Supabase confirms PASSWORD_RECOVERY.
// Never treat a URL parameter alone (or an old logged-in session) as proof.
supabase.auth.onAuthStateChange((event,session) => {
  if (event === 'SIGNED_OUT') { recoveryUserId=null;showLogin() }
  if (event === 'PASSWORD_RECOVERY' && recoveryPending && session?.user?.id) {
    recoveryUserId=session.user.id
    showLogin()
    $('login-panel').hidden=true
    $('password-recovery-panel').hidden=false
    message('')
    if(recoverySignal)recoverySignal()
  }
})

async function init() {
  const { data, error } = await supabase.auth.getSession()
  // The auth client processes the incoming link before getSession resolves.
  if(recoveryArrival){
   // Auth-js may notify PASSWORD_RECOVERY on a later task after session initialization.
   if(!error&&!recoveryUserId&&data?.session){
    await new Promise(resolve=>{
     const timer=setTimeout(()=>{recoverySignal=null;resolve()},2500)
     recoverySignal=()=>{clearTimeout(timer);recoverySignal=null;resolve()}
    })
   }
   recoveryPending=false
   if(!error&&recoveryUserId&&data?.session?.user?.id===recoveryUserId)return
   recoveryUserId=null;showLogin();cleanRecoveryUrl()
   if(data?.session)await supabase.auth.signOut({scope:'local'})
   message('Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Hãy yêu cầu gửi lại email.',true)
   return
  }
  if (error || !data?.session) {
    showLogin()
    return
  }
  try {
    await loadCodes()
  } catch {
    showLogin()
    await supabase.auth.signOut()
    message('Vui lòng đăng nhập lại bằng tài khoản Admin.', true)
  }
}

init()

function studentMessage(c){return 'Chào '+c.student_label+'! Mã truy cập HUONGIU TOPIK của bạn: '+c.access_code+' · Thời hạn: '+c.duration_months+' tháng. Link: https://onthitopik.netlify.app/ . Vui lòng giữ mã riêng, tối đa 3 thiết bị/trình duyệt.'}
async function extendClass(){
 const cl=$('class-filter').value;if(!cl||cl==='__none__'){message('Chọn một lớp cụ thể trước khi gia hạn.',true);return}
 const n=codes.filter(c=>c.class_code===cl&&c.status!=='revoked').length
 const input=prompt('Gia hạn lớp '+cl+' ('+n+' mã chưa thu hồi), nhập số tháng 1–12:','3');if(input===null)return
 const months=Number(input);if(!Number.isInteger(months)||months<1||months>12){message('Số tháng không hợp lệ.',true);return}
 if(!confirm('Gia hạn '+n+' mã lớp '+cl+' thêm '+months+' tháng?'))return
 await run(async()=>{const count=await rpc('huongiu_admin_extend_class_v3',{p_class:cl,p_months:months});await loadCodes();message('Đã gia hạn '+count+' mã.')})
}
async function manageDevices(c){
 if(!authorized||busy)return
 await run(async()=>{const rows=await rpc('huongiu_admin_devices_v3',{p_code_id:c.id})
 if(!rows.length){message('Chưa có thiết bị đăng ký.');return}
 const input=prompt(c.student_label+' – '+rows.length+'/3 thiết bị\n'+rows.map((d,i)=>(i+1)+'. '+(d.label||'Trình duyệt')+' · '+date(d.seen_at)).join('\n')+'\nNhập số để xóa một thiết bị, hoặc 0 để đặt lại tất cả.')
 if(input===null)return;const n=Number(input);if(!input.trim()||!Number.isInteger(n)||n<0||n>rows.length){message('Lựa chọn không hợp lệ.',true);return}
 if(!confirm('Đăng xuất '+(n===0?'tất cả thiết bị':rows[n-1].label)+'? Giữ nguyên mã và tiến độ.'))return
 await rpc('huongiu_admin_reset_device_v3',{p_code_id:c.id,p_device:n===0?null:rows[n-1].id});await loadCodes();message('Đã đặt lại thiết bị.')
 })
}

// Codes never enter the cached list or browser storage. Show a single code for 30 seconds.
function renderCodeCell(row,c){
 const td=cell(row,''),mask=c.code_hint?'••••'+c.code_hint:'—',value=node('span',mask);
 td.append(value)
 if(c.status==='revoked')return
 if(!c.code_saved){td.append(node('small','Chưa lưu mã gốc'));return}
 const controls=node('div');td.append(controls)
 let shown=false,timer=0
 const hide=()=>{clearTimeout(timer);value.textContent=mask;shown=false;toggle.textContent='Hiện';toggle.setAttribute('aria-expanded','false')}
 const toggle=node('button','Hiện',{type:'button',className:'secondary'});toggle.setAttribute('aria-expanded','false')
 const copy=node('button','Copy',{type:'button',className:'secondary'})
 const obtain=async()=>{const r=await rpc('huongiu_admin_reveal_code_v4',{p_code_id:c.id});if(!authorized||!td.isConnected||!r?.access_code)throw Error('CODE_NOT_AVAILABLE');return r.access_code}
 toggle.onclick=()=>{if(!authorized||busy)return;if(shown){hide();return}
 void run(async()=>{const raw=await obtain();value.textContent=raw;shown=true;toggle.textContent='Ẩn';toggle.setAttribute('aria-expanded','true');timer=setTimeout(hide,30000)})}
 copy.onclick=()=>{if(!authorized||busy)return;void run(async()=>{const raw=await obtain();try{await navigator.clipboard.writeText(raw);message('Đã sao chép mã của '+c.student_label+'.')}catch{value.textContent=raw;shown=true;toggle.textContent='Ẩn';toggle.setAttribute('aria-expanded','true');clearTimeout(timer);timer=setTimeout(hide,30000);message('Không sao chép tự động được. Chọn mã đang hiện để copy.',true)}})}
 controls.append(toggle,copy)
}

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

const statusNames = {
  active: 'Đang hoạt động',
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
  codes = []
  issued=[]
  selectedRows=[]
  if($('issued-panel'))$('issued-panel').hidden=true
  if($('issued-output'))$('issued-output').textContent=''
  if($('issued-student'))$('issued-student').replaceChildren()
  if($('old-code-import'))$('old-code-import').value=''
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

  const search=$('search').value.trim().toLowerCase()
  const filter=$('status-filter').value
  const klass=$('class-filter').value
  const list=$('code-list')
  list.replaceChildren()
  const seq=new Map()
  selectedRows=[...codes].sort((a,b)=>(a.class_code||'').localeCompare(b.class_code||'','vi')||String(a.student_label||'').localeCompare(String(b.student_label||''),'vi')).map(c=>{
    const k=c.class_code||'';const n=(seq.get(k)||0)+1;seq.set(k,n);return {...c,stt:n}
  }).filter(c=>String(c.student_label??'').toLowerCase().includes(search)&&(!filter||c.status===filter)&&(!klass||(klass==='__none__'?!c.class_code:c.class_code===klass)))
  for(const c of selectedRows){
    const row=document.createElement('tr')
    cell(row,c.class_code||'—')
    cell(row,c.stt)
    cell(row,c.student_label)
    renderCodeCell(row,c)
    cell(row,date(c.activated_at))
    cell(row,date(c.expires_at))
    cell(row,date(c.last_seen_at))
    cell(row,c.modules_7d?.length?c.activity_days_7d+' ngày · '+c.modules_7d.join(', '):'Chưa ghi nhận')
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
function exportManage(){
 downloadExcel([['Mã lớp','STT','Họ tên','Mã truy cập (che)','Ngày kích hoạt','Ngày hết hạn','Lần truy cập gần nhất','Hoạt động 7 ngày','Thiết bị đăng ký','Trạng thái'],...selectedRows.map(c=>[c.class_code,c.stt,c.student_label,c.code_hint?'••••'+c.code_hint:'',date(c.activated_at),date(c.expires_at),date(c.last_seen_at),c.modules_7d?.length?c.activity_days_7d+' ngày · '+c.modules_7d.join(', '):'Chưa ghi nhận',String(c.registered_devices||0)+'/3',statusNames[c.status]||c.status])],'HUONGIU_DANH_SACH_HOC_VIEN.xlsx')
}
function mountManagement(){
 const form=$('create-form')
 const l=node('label','Mã lớp'),input=node('input','',{id:'class-code',maxLength:40,placeholder:'VD: TOPIK4-A'});l.append(input);form.prepend(l)
 const filters=$('status-filter').parentElement,klass=node('select','',{id:'class-filter'});klass.append(new Option('Tất cả lớp',''));filters.prepend(klass);klass.onchange=render
 const exp=node('button','Xuất Excel danh sách',{type:'button',className:'secondary'});exp.onclick=exportManage;filters.append(exp);const ext=node('button','Gia hạn cả lớp',{type:'button',className:'secondary'});ext.onclick=extendClass;filters.append(ext)
 const head=$('code-list').closest('table').querySelector('thead tr')
 head.replaceChildren(...['Mã lớp','STT','Họ tên','Mã truy cập','Kích hoạt','Hết hạn','Lần học cuối','Hoạt động 7 ngày','Thiết bị đăng ký','Trạng thái','Thao tác'].map(t=>node('th',t)))
 const details=node('details');details.append(node('summary','Cấp mã hàng loạt (tối đa 150 học viên)'))
 const batchClass=appendInput(details,'batch-class','Mã lớp mặc định')
 const names=node('textarea','',{id:'batch-names',rows:9,placeholder:'Mỗi dòng: họ tên\nHoặc dán 2 cột: mã lớp [Tab] họ tên'});names.style.width='100%';details.append(names)
 const dur=node('select','',{id:'batch-months'});for(const n of [1,3,6,12])dur.append(new Option(n+' tháng',n));dur.value='3';details.append(dur)
 const btn=node('button','Tạo mã hàng loạt',{type:'button'});details.append(btn)
 const p=node('p','Chưa tạo mã. Mỗi nhóm 10 người được xử lý riêng để tránh quá tải.');details.append(p)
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
 form.after(details,recover,issuedPanel)
 btn.onclick=async()=>{
  if(!authorized||busy||batchMode)return
  const rows=names.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(line=>{
    const parts=line.split(/\t|\|/);return {class_code:parts.length>1?parts[0].trim():batchClass.value.trim(),name:parts.length>1?parts.slice(1).join(' ').trim():line}
  })
  if(!rows.length||rows.length>150||rows.some(r=>!r.name||r.name.length>120||r.class_code.length>40)){message('Nhập từ 1 đến 150 học viên và mã lớp hợp lệ.',true);return}
  const k=r=>r.class_code.toLowerCase()+'|'+r.name.toLowerCase()
  if(new Set(rows.map(k)).size!==rows.length||rows.some(r=>codes.some(c=>c.status!=='revoked'&&k({class_code:c.class_code||'',name:c.student_label||''})===k(r)))){message('Có học viên trùng tên trong cùng lớp. Kiểm tra trước khi tạo.',true);return}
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
    names.value='';await loadCodes();message('Đã tạo đủ mã; hãy tải Excel mã đầy đủ ngay.')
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

$('login-form').addEventListener('submit', event => {
  event.preventDefault()
  run(async () => {
    const { error } = await supabase.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value
    })
    $('password').value = ''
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

supabase.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT') showLogin()
})

async function init() {
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) {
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

import { attachStudentName } from './student-identity.js'
import '@fontsource-variable/noto-sans-kr'
import './exam.css'
import './huongiu-ui.css'
import './exam-smart.css'
import './exam-reading-master.css'
import { readMasterReview, renderMasterReview } from './exam-reading-master.js'
import { normalizeBilingual, alignBilingual, checkedBilingualPairs, parseReadingBilingual } from './exam-bilingual.js'
import { rich, setRich, richValue } from './rich-text.js'
import { examAPI as api } from './exam-api.js'

const $ = id => document.getElementById(id)
const screen = $('screen')
let attempt = null
let index = 0
let answers = new Map()
let pending = new Map()
let saving = null
let saveTimer = null
let clock = null
let deadline = null
let busy = false
let submitting = false
let flagged = new Set()
let attemptLabel = ''
let focusMode = false
let confirming = false
let saveFailed = false
let navigatorMode = 'omr'
let fontSize = 18
try {
  const saved = Number(localStorage.getItem('huongiu-reading-font'))
  if ([16,18,21].includes(saved)) fontSize = saved
} catch {}

const el = (tag, text = '', cls = '') => {
  const n = document.createElement(tag)
  n.textContent = text ?? ''
  if (cls) n.className = cls
  return n
}

const message = text => {
  $('notice').textContent = text
}

function error(e) {
  const labels = {
    DEVICE_LIMIT: 'Mã đã đủ 3 thiết bị. Liên hệ giáo viên để đặt lại.',
    DEVICE_MISMATCH: 'Thiết bị không khớp. Vui lòng nhập lại mã.',
    INVALID_SESSION: 'Phiên đăng nhập không hợp lệ.',
    ACCESS_CODE_REJECTED: 'Mã truy cập không hợp lệ.',
    CONTENT_UNAVAILABLE: 'Nội dung chưa được mở.',
    TIME_EXPIRED: 'Đã hết thời gian làm bài.',
    NETWORK_ERROR: 'Không thể kết nối máy chủ.',
    REQUEST_TIMEOUT: 'Kết nối quá thời gian.'
  }
  message(labels[e.code || e.message] || e.message || 'Có lỗi xảy ra.')
  if (e.code === 'INVALID_SESSION') logout()
}

function button(text, fn, cls = '') {
  const b = el('button', text, cls)
  b.type = 'button'
  b.addEventListener('click', async () => {
    if (b.disabled) return
    b.disabled = true
    try { await fn() }
    catch (e) { error(e) }
    finally {
      if (b.isConnected) b.disabled = false
    }
  })
  return b
}

function panel(title, parent = screen) {
  const p = el('section', '', 'panel')
  p.append(el('h2', title))
  parent.append(p)
  return p
}

function title(item) {
  return [item.title_ko, item.title_vi]
    .filter(Boolean).join(' · ')
}

function logout() {
  clearTimeout(saveTimer)
  clearInterval(clock)
  api.logout()
  attempt = null
  pending.clear()
  answers.clear()
  screen.querySelectorAll('dialog[open]').forEach(d=>d.close())
  screen.replaceChildren()
  $('workspace').hidden = true
  $('logout').hidden = true
  $('login').hidden = false
  $('code').value = ''
}

async function openWorkspace() {
  $('login').hidden = true
  $('workspace').hidden = false
  $('logout').hidden = false
  await catalog()
}

$('login-form').addEventListener('submit', async e => {
  e.preventDefault()
  if (busy) return
  busy = true
  const submit = e.target.querySelector('button')
  submit.disabled = true
  try {
    await api.activate($('code').value)
    $('code').value = ''
    message('')
    await openWorkspace()
  } catch (e) { error(e) }
  finally {
    busy = false
    submit.disabled = false
  }
})

async function leaveAttempt() {
  clearTimeout(saveTimer)

  if (attempt && (pending.size || saving)) {
    try {
      await flush()
    } catch (e) {
      if (e.code !== 'TIME_EXPIRED') throw e

      const discard = confirm(
        'Đã hết giờ. Các đáp án chưa lưu không thể được ghi nhận. ' +
        'Bạn có muốn rời bài và giữ các đáp án đã lưu không?'
      )

      if (!discard) {
        throw new Error('Hãy nộp bài để hoàn thành lượt thi.')
      }

      pending.clear()
    }
  }

  clearInterval(clock)
  attempt = null
  deadline = null
}

async function catalog() {
  await leaveAttempt()
  screen.replaceChildren()
  message('Đang tải danh mục...')
  const [data, types] = await Promise.all([api.catalog(), api.listTypes()])
  message('')
  const skills = panel('Phòng thi TOPIK II')
  skills.classList.add('hu-exam-skills')
  const skillGrid = el('div', '', 'hu-skill-grid')
  for (const [name, ko, icon, enabled, tone] of [
    ['Nghe', '듣기', '♫', false, 'listen'],
    ['Đọc', '읽기', '▤', true, 'read'],
    ['Viết', '쓰기', '✎', false, 'write']
  ]) {
    const tile = button('', () => tone==='listen' ? location.assign('/listening.html') : collections.scrollIntoView({block:'start'}), 'hu-skill '+tone)
    tile.append(el('span', icon, 'hu-skill-icon'), el('strong', name+' · '+ko),
      el('small', enabled ? 'Bắt đầu luyện thi' : 'Đang phát triển'))
    tile.disabled = !enabled
    skillGrid.append(tile)
    if(tone==='listen'){
      // Admin or enabled Listening members; exam catalog already validates the TOPIK code.
      tile.querySelector('small').textContent='Đang kiểm tra quyền…'
      import('./supabase-client.js').then(async ({supabase})=>{
        const {data,error}=await supabase.rpc('huongiu_listening_l42',{p_action:'whoami',p_token:null,p_args:{}})
        if(!tile.isConnected)return
        if(!error&&(data?.admin===true||data?.members_enabled===true)){
          tile.disabled=false
          tile.querySelector('small').textContent='Bắt đầu luyện thi'
        }else{
          tile.querySelector('small').textContent=error?'Chưa kiểm tra được quyền':'Chưa mở quyền'
        }
      }).catch(()=>{if(tile.isConnected)tile.querySelector('small').textContent='Chưa kiểm tra được quyền'})
    }
  }
  skills.append(skillGrid)
  const collections = panel('Thư viện đề thi Đọc')
  const items = data.collections.filter(c => ['official','mock'].includes(c.category))
    .sort((a,b) => Number(b.category==='official')-Number(a.category==='official'))
  if (!items.length) collections.append(el('p','Chưa có bộ đề được mở.'))
  for (const c of items) {
    const card = button('', () => {
      if(c.category==='official') return officialModes(c, types.types)
      return listExams(c)
    }, 'hu-exam-collection')
    card.append(el('span', c.category==='official'?'▤':'☷', 'hu-collection-icon'))
    const copy=el('span','','hu-collection-copy')
    copy.append(el('strong',title(c)),el('small',c.exam_count+' đề'+
      (c.category==='official'?' · Thi theo kỳ hoặc luyện theo dạng':'')))
    card.append(copy,el('span','›','hu-collection-chevron'))
    collections.append(card)
  }
  // Keep the existing practice entry available even if no official collection is open.
  if(!items.some(c=>c.category==='official') && types.types.length) {
    collections.append(button('Luyện theo dạng bài',()=>listTypes(types.types)))
  }
}

function officialModes(collection, types) {
  screen.replaceChildren()
  screen.append(button('← Thư viện đề thi',catalog))
  const p=panel(title(collection))
  p.append(button('▤  Thi theo kỳ · Full đề',()=>listExams(collection),'hu-exam-mode'),
    button('☷  Luyện theo dạng bài',()=>listTypes(types,collection),'hu-exam-mode'))
}
function listTypes(types, collection) {
  screen.replaceChildren()
  screen.append(button('← Quay lại',()=>collection?officialModes(collection,types):catalog()))
  const practice=panel('Luyện đề theo dạng')
  if(!types.length) practice.append(el('p','Chưa có dạng bài được mở.'))
  const grid=el('div','','grid')
  practice.append(grid)
  for(const t of types){
    const p=panel(title(t),grid)
    p.append(el('p',`Câu ${t.first_question}–${t.last_question} · ${t.question_count} câu`))
    if(t.strategy_vi)p.append(rich('p',t.strategy_vi))
    p.append(button('Luyện tập',()=>start('practice',t.id,title(t))))
  }
}

async function listExams(collection) {
  const data = await api.listExams(collection.id)
  screen.replaceChildren()
  const official = collection.category === 'official'
  const bar = el('div','','hu-smart-catalog-head')
  bar.append(button('← Thư viện đề thi', catalog,'hu-smart-secondary'),
    el('span','HUONGIU TOPIK II','hu-smart-brand-mini'))
  screen.append(bar)
  const p = el('section','','hu-smart-catalog')
  const heading = el('div','','hu-smart-catalog-intro')
  heading.append(el('div','HUONGIU TOPIK II '+(official?'기출문제':'모의고사'),'hu-smart-catalog-brand'),
    el('h2',title(collection)),el('p',data.exams.length+' đề · 읽기'))
  p.append(heading)
  const grid = el('div','','hu-smart-exam-grid')
  for (const exam of data.exams) {
    const card = el('article','','hu-smart-exam-card')
    const cover = el('div','','hu-smart-exam-cover')
    cover.append(el('span','HUONGIU','hu-smart-card-brand'),
      el('span','TOPIK II '+(official?'기출문제':'모의고사'),'hu-smart-card-ko'),
      el('h3',exam.title_ko || exam.title_vi || 'TOPIK II 읽기'))
    if(exam.title_vi && exam.title_vi!==exam.title_ko) cover.append(el('p',exam.title_vi))
    const info = el('div','','hu-smart-exam-info')
    const meta = el('div','','hu-smart-card-meta')
    meta.append(el('span',exam.total_questions+' câu'),el('span',exam.duration_minutes+' phút'),
      el('span',exam.total_score+' điểm'))
    info.append(meta,button('Làm bài · 시험 시작 →',()=>start('exam',exam.id,title(exam)),'hu-smart-start'))
    card.append(cover,info)
    grid.append(card)
  }
  if(!data.exams.length) p.append(el('p','Chưa có đề được mở.'))
  p.append(grid)
  screen.append(p)
}

async function start(mode, id, label = '') {
  if (busy) return
  if (!confirm('Bạn có muốn bắt đầu bài thi này?')) return
  busy = true
  try {
    const result = mode === 'exam'
      ? await api.startExam(id)
      : await api.startPractice(id)
    await loadAttempt(result.attempt_id, label)
  } finally { busy = false }
}

async function loadAttempt(id, label = '') {
  await leaveAttempt()
  const data = await api.getAttempt(id)
  if (data.status === 'submitted') {
    await review(id)
    return
  }
  attempt = data
  attemptLabel = label || title(data) || 'TOPIK II 읽기'
  focusMode = false
  confirming = false
  navigatorMode = 'omr'
  saveFailed = false
  message('')
  flagged = new Set()
  index = 0
  answers = new Map(data.questions.map(
    q => [q.question_id, q.selected_option]
  ))
  pending = new Map()
  deadline = data.deadline_at
    ? performance.now() + Math.max(0,
        Date.parse(data.deadline_at) -
        Date.parse(data.server_time))
    : null
  renderQuestion()
  clock = setInterval(tick, 250)
  tick()
}

function expired() {
  return deadline !== null &&
    performance.now() >= deadline
}

function tick() {
  const timer = $('timer')
  if (!timer || !attempt) return
  if (deadline === null) {
    timer.textContent = 'Không giới hạn'
    return
  }
  const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
  timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  timer.classList.toggle('hu-smart-urgent', seconds <= 300)
  if (seconds === 0) {
    screen.querySelectorAll('.option, .clear-answer, [data-smart-answer]')
      .forEach(b => b.disabled = true)
    clearInterval(clock)
    message('Hết giờ. Hãy nộp bài với đáp án đã lưu.')
  }
}
function choose(id, value) {
  if (!attempt || expired() || submitting || confirming) return
  if (answers.get(id) === value) return
  answers.set(id, value)
  pending.set(id, value)
  saveFailed = false
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { flush().catch(error) }, 600)
  updateLiveSummary()
}

function updateSaveStatus() {
  const b = $('hu-save-status')
  if(!b || !attempt) return
  b.textContent = saveFailed ? 'Lưu lại' : saving ? 'Đang lưu…' : pending.size ? 'Chờ lưu…' : '✓ Đã lưu'
  b.classList.toggle('hu-save-failed',saveFailed)
  b.title = saveFailed ? 'Chưa lưu được. Bấm để thử lại.' : 'Bấm để lưu ngay'
}
function updateLiveSummary(){
  if(!attempt)return
  const total=attempt.questions.length
  const done=[...answers.values()].filter(v=>v!=null).length
  const label=$('hu-live-count')
  if(label)label.textContent=`${done}/${total} câu`
  const meter=$('hu-live-progress')
  if(meter){meter.max=total;meter.value=done}
  const q=attempt.questions[index]
  screen.querySelectorAll('.hu-smart-question .option').forEach((b,i)=>{
    const selected=answers.get(q.question_id)===i+1
    b.classList.toggle('selected',selected)
    b.setAttribute('aria-pressed',String(selected))
  })
  screen.querySelectorAll('[data-smart-row]').forEach(row=>{
    const i=Number(row.dataset.smartRow)
    const item=attempt.questions[i]
    if(!item)return
    const value=answers.get(item.question_id)
    row.classList.toggle('hu-answered',value!=null)
    row.classList.toggle('hu-flagged',flagged.has(item.question_id))
    row.classList.toggle('hu-current',i===index)
    const jump=row.matches('button')?row:row.querySelector('.hu-omr-number')
    if(jump){
      jump.setAttribute('aria-current',i===index?'true':'false')
      jump.setAttribute('aria-label',`Câu ${i+1}${value!=null?', đã chọn '+value:', chưa làm'}${flagged.has(item.question_id)?', xem lại':''}`)
    }
    row.querySelectorAll('[data-smart-answer]').forEach(b=>{
      const selected=value===Number(b.dataset.smartAnswer)
      b.classList.toggle('hu-filled',selected)
      b.setAttribute('aria-pressed',String(selected))
      b.disabled=expired()||submitting
    })
  })
  screen.querySelectorAll('.hu-smart-first-blank').forEach(b=>b.disabled=done===total)
  updateSaveStatus()
}

async function flush() {
  if (saving) return saving
  if (!attempt || !pending.size) return

  const id = attempt.attempt_id

  saving = Promise.resolve().then(async () => {
    while (pending.size) {
      if (!attempt || attempt.attempt_id !== id) {
        throw new Error('Attempt changed during save')
      }

      const batch = [...pending].map(
        ([question_id, selected_option]) =>
          ({ question_id, selected_option })
      )

      await api.saveResponses(id, batch)

      for (const r of batch) {
        if (pending.get(r.question_id) === r.selected_option) {
          pending.delete(r.question_id)
        }
      }
    }

    saveFailed=false
    if(!expired()) message('')
  })

  updateSaveStatus()
  try {
    await saving
  } catch(e) {
    saveFailed=true
    throw e
  } finally {
    saving = null
    updateSaveStatus()
  }
}

function smartDialog(title, cls='') {
  const dlg=el('dialog','','hu-smart-dialog '+cls)
  const head=el('div','','hu-smart-dialog-head')
  const heading=el('h2',title)
  heading.id='hu-smart-dialog-title'
  dlg.setAttribute('aria-labelledby',heading.id)
  head.append(heading,button('Đóng',()=>dlg.close(),'hu-smart-secondary'))
  dlg.append(head)
  dlg.addEventListener('close',()=>dlg.remove(),{once:true})
  screen.append(dlg)
  return dlg
}

function media(parent, id, kind, mediaId, automatic=false) {
  if(!automatic){
    const load=button('Hiển thị ảnh · 이미지 보기',async()=>{
      const data=await api.media(id,kind,mediaId)
      if(!load.isConnected)return
      const img=el('img')
      img.alt='Hình ảnh câu hỏi'
      img.referrerPolicy='no-referrer'
      img.addEventListener('error',()=>{if(img.isConnected){img.replaceWith(load);message('Không tải được ảnh. Hãy thử lại.')}})
      img.src=data.signed_url
      load.replaceWith(img)
    })
    parent.append(load)
    return
  }
  const host=el('div','','hu-smart-media')
  const failure=()=>{if(!host.isConnected)return;host.replaceChildren(
    el('p','Không tải được ảnh.'),button('Thử lại',load,'hu-smart-secondary'))}
  async function load(){
    if(!host.isConnected)return
    host.replaceChildren(el('p','Đang tải ảnh…','hu-smart-muted'))
    try{
      const data=await api.media(id,kind,mediaId)
      if(!host.isConnected)return // response from an old question must not enter the next
      const img=el('img')
      img.alt='Hình ảnh câu hỏi'
      img.referrerPolicy='no-referrer'
      img.addEventListener('error',failure,{once:true})
      img.src=data.signed_url
      const zoom=button('Phóng to ↗',()=>{
        if(screen.querySelector('dialog[open]'))return
        const dlg=smartDialog('Hình ảnh câu hỏi','hu-smart-image-dialog')
        const large=el('img')
        large.alt=img.alt
        large.referrerPolicy='no-referrer'
        large.src=img.src
        dlg.append(large)
        dlg.showModal()
      },'hu-smart-zoom')
      host.replaceChildren(img,zoom)
    }catch(e){ if(host.isConnected){failure();error(e)} }
  }
  host.append(button('Hiển thị ảnh · 이미지 보기',load,'hu-smart-secondary'))
  parent.append(host)
  if(automatic) queueMicrotask(()=>{if(host.isConnected)void load()})
}

// Same answer Map and save queue in both views. No new API or data.
function navigateQuestion(i){
  if(!attempt || !Number.isInteger(i) || i<0 || i>=attempt.questions.length || submitting || confirming)return
  if(i===index)return
  const old=attempt.questions[index]
  const next=attempt.questions[i]
  const same=old.group_id!=null && old.group_id===next.group_id
  const sharedScroll=same?(screen.querySelector('.hu-smart-shared')?.scrollTop||0):0
  index=i
  renderQuestion({sharedScroll,skipShared:same})
}

function makeNavigator(mode, onToggle, onJump, inDialog=false) {
  const total=attempt.questions.length
  const host=el('section','','hu-smart-navigator')
  const head=el('div','','hu-smart-nav-head')
  const titleBlock=el('div','','hu-smart-nav-title')
  titleBlock.append(el('strong','답안지'),el('small','Phiếu trả lời'))
  head.append(titleBlock)
  const tabs=el('div','','hu-smart-nav-tabs')
  for(const [v,label] of [['grid','Số câu'],['omr','OMR']]){
    const b=button(label,()=>onToggle(v),'hu-smart-tab')
    b.setAttribute('aria-pressed',String(v===mode));tabs.append(b)
  }
  host.append(head,tabs)
  const legend=el('div','','hu-smart-legend')
  for(const [cls,label] of [['done','Đã làm'],['blank','Chưa làm'],['flag','Xem lại']]){
    const val=el('span','','hu-smart-legend-item')
    val.append(el('i','',cls),el('span',label));legend.append(val)
  }
  host.append(legend)
  const list=el('div','',mode==='grid'?'hu-smart-jump-grid':'hu-smart-omr')
  if(mode==='grid'){
    attempt.questions.forEach((item,i)=>{
      const b=button(String(i+1),()=>onJump(i),'hu-smart-jump')
      b.dataset.smartRow=String(i)
      list.append(b)
    })
  }else{
    // Desktop: two blocks to resemble an answer sheet. Touch sheet: one wide block.
    const half=(inDialog || total<25)?total:Math.ceil(total/2)
    for(let start=0;start<total;start+=half){
      const block=el('div','','hu-smart-omr-block')
      const headings=el('div','','hu-smart-omr-head')
      for(const col of ['#','1','2','3','4'])headings.append(el('span',col))
      block.append(headings)
      for(let i=start;i<Math.min(start+half,total);i++){
        const item=attempt.questions[i]
        const row=el('div','','hu-omr-row')
        row.dataset.smartRow=String(i)
        row.append(button(String(i+1),()=>onJump(i),'hu-omr-number'))
        for(let a=1;a<=4;a++){
          const b=button(String(a),()=>{
            choose(item.question_id,a)
            if(i!==index)onJump(i)
          },'hu-omr-bubble')
          b.dataset.smartAnswer=String(a)
          b.setAttribute('aria-label',`Câu ${i+1}, phương án ${a}`)
          row.append(b)
        }
        block.append(row)
      }
      list.append(block)
    }
  }
  host.append(list)
  const firstBlank=button('Đến câu chưa làm →',()=>{
    const i=attempt.questions.findIndex(q=>answers.get(q.question_id)==null)
    if(i>=0)onJump(i)
  },'hu-smart-secondary hu-smart-first-blank')
  host.append(firstBlank)
  return host
}
function openAnswerSheet(){
  if(screen.querySelector('dialog[open]'))return
  const dlg=smartDialog('Phiếu trả lời · 답안지','hu-smart-sheet')
  const holder=el('div','','hu-smart-sheet-body')
  dlg.append(holder)
  function jump(i){dlg.close();navigateQuestion(i)}
  function draw(mode){holder.replaceChildren(makeNavigator(mode,draw,jump,true));updateLiveSummary()}
  draw('grid')
  dlg.showModal()
}
function openSettings(){
  if(screen.querySelector('dialog[open]'))return
  const dlg=smartDialog('Cỡ chữ','hu-smart-settings')
  const sizes=el('div','','hu-smart-size-options')
  for(const size of [16,18,21]){
    const b=button(size+' px',()=>{
      fontSize=size
      try{localStorage.setItem('huongiu-reading-font',String(fontSize))}catch{}
      screen.querySelector('.hu-smart-live')?.style.setProperty('--smart-font',fontSize+'px')
      sizes.querySelectorAll('button').forEach((btn,i)=>btn.setAttribute('aria-pressed',String([16,18,21][i]===fontSize)))
    },'hu-smart-secondary')
    b.setAttribute('aria-pressed',String(size===fontSize));sizes.append(b)
  }
  dlg.append(sizes)
  dlg.showModal()
}

// Display-only reflow of PDF/OCR line wraps. Keep source words, semantic
// paragraph breaks, inline emphasis/underlining and structured exam material.
function formatExamFlow(value) {
  const raw = String(value ?? '').replace(/\r\n?/g, '\n')
  const keepBlank = text => text.replace(/\(([ \t\u00a0]{2,})\)/g,
    (_, spaces) => '(' + spaces.replace(/[ \t]/g, '\u00a0') + ')')
  if (/<\/?(?:table|thead|tbody|tr|td|th|ul|ol|li|hr|pre)\b/i.test(raw)) return keepBlank(raw)
  const visible = line => line.replace(/<[^>]*>/g, '').trim()
  const marker = /^\s*(?:[①②③④⑤⑥⑦⑧⑨⑩㉠㉡㉢㉣◆※▶•▪]|[（(]\s*[가나다라ㄱㄴㄷㄹ㉠㉡㉢㉣]\s*[）)]|[가나다라][.)]\s|\d+[.)]\s|[-+]\s|(?:남자|여자|보기|제목|조사 기관)\s*[:：]|<보기>|\[보기\])/
  let text = raw
    .replace(/&#(?:0*13|x0*d);(?:&#(?:0*10|x0*a);)?/gi,'\n')
    .replace(/&#(?:0*10|x0*a);|&NewLine;/gi,'\n')
    .replace(/<br\b[^>]*>/gi,'\n')
    .replace(/&nbsp;|&#0*160;|&#x0*a0;|\u00a0/gi,' ')

  // Some imports store each visual PDF line as a separate paragraph/div.
  // Only unwrap a complete, flat sequence; retain genuine paragraph boundaries.
  const blocks = [...text.matchAll(/<(p|div)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)]
  let flat = false
  if (blocks.length && blocks.map(m=>m[0]).join('').replace(/\s/g,'') === text.replace(/\s/g,'')
      && blocks.every(m=>!/<\/?(?:p|div)\b/i.test(m[2]))) {
    if (blocks.some(m=>marker.test(visible(m[2])))) return keepBlank(raw)
    let joined = ''
    for (let i=0;i<blocks.length;i++) {
      const line = blocks[i][2].trim()
      const prev = i ? visible(blocks[i-1][2]) : ''
      if(i) joined += !prev || !visible(line) || /[.!?。？！]["'”’)]?$/.test(prev) ? '\n\n' : ' '
      joined += line
    }
    text=joined
    flat=true
  }
  const lines = text.split('\n')
  const substantive = lines.filter(line=>visible(line).length)
  const ko = (raw.match(/[가-힣]/g) || []).length
  if (ko < 24 || !/[.!?。？！]/.test(raw)
      || substantive.some(line=>marker.test(line.trim())||marker.test(visible(line)))) return keepBlank(raw)
  // Do not rewrite complex block structures, even if their text looks like prose.
  if(!flat && /<\/?(?:p|div)\b/i.test(text)) return keepBlank(raw)
  return keepBlank(lines.join('\n').split(/\n(?:[ \t]*\n)+/).map(paragraph =>
    paragraph.replace(/[ \t]*\n[ \t]*/g, ' ')
  ).join('\n\n'))
}

function renderQuestion({sharedScroll=0,skipShared=false}={}) {
  if (!attempt) return
  const q=attempt.questions[index]
  if(!q)return
  screen.replaceChildren()
  const live=el('div','','hu-smart-live')
  live.style.setProperty('--smart-font',fontSize+'px')
  live.classList.toggle('hu-smart-focus',focusMode)
  const header=el('header','','hu-smart-header')
  const brand=el('div','','hu-smart-brand')
  brand.append(el('span','✿','hu-smart-brand-mark'),el('div','HUONGIU','hu-smart-brand-name'))
  const name=el('div','','hu-smart-session')
  name.append(el('small','TOPIK II · 읽기'),el('strong',attemptLabel))
  const count=el('span','','hu-smart-count')
  count.id='hu-live-count'
  const timer=el('strong','','hu-smart-timer');timer.id='timer'
  timer.setAttribute('aria-label','Thời gian còn lại')
  const settings=button('Aa',openSettings,'hu-smart-tool')
  settings.setAttribute('aria-label','Đổi cỡ chữ')
  const focus=button(focusMode?'Hiện phiếu':'Tập trung',()=>{
    focusMode=!focusMode
    live.classList.toggle('hu-smart-focus',focusMode)
    focus.textContent=focusMode?'Hiện phiếu':'Tập trung'
    focus.setAttribute('aria-pressed',String(focusMode))
  },'hu-smart-tool hu-smart-focus-toggle')
  focus.setAttribute('aria-pressed',String(focusMode))
  const save=button('✓ Đã lưu',flush,'hu-smart-save');save.id='hu-save-status'
  save.setAttribute('aria-live','polite')
  const submit=button('Nộp bài',submitAttempt,'hu-smart-primary hu-smart-submit')
  submit.disabled=submitting
  const exit=button('Thoát',async()=>{
    if(submitting||confirming)return
    if(confirm('Rời phòng thi? Bạn có thể tiếp tục từ lịch sử làm bài. Thời gian thi vẫn chạy.'))await catalog()
  },'hu-smart-tool hu-smart-exit')
  header.append(brand,name,count,timer,save,settings,focus,exit,submit)
  const track=el('progress','','hu-smart-progress');track.id='hu-live-progress'
  track.setAttribute('aria-label','Tiến độ làm bài')
  live.append(header,track)

  const middle=el('div','','hu-smart-middle')
  const paper=el('div','','hu-smart-paper')
  const group=attempt.groups.find(g=>g.group_id===q.group_id)
  // Only split a genuine shared passage, never separate normal isolated question content.
  const shared=!!group?.passage_ko && attempt.questions.filter(item=>item.group_id===q.group_id).length>1
  paper.classList.toggle('hu-smart-has-shared',shared)
  const question=el('article','','hu-smart-question')
  const card=el('div','','hu-smart-question-card')
  const heading=el('div','','hu-smart-question-head')
  const num=el('div','','hu-smart-question-title')
  num.append(el('span',String(index+1).padStart(2,'0'),'hu-smart-number-badge'),
    el('h2',`Câu ${index+1} · 문항 ${q.question_number}`))
  const flag=button('',()=>{
    if(flagged.has(q.question_id))flagged.delete(q.question_id)
    else flagged.add(q.question_id)
    paintFlag();updateLiveSummary()
  },'hu-smart-flag')
  function paintFlag(){
    const active=flagged.has(q.question_id)
    flag.textContent=active?'⚑ Đã đánh dấu':'⚐ Xem lại'
    flag.setAttribute('aria-pressed',String(active))
  }
  paintFlag();heading.append(num,flag);card.append(heading)
  if(q.exam_number)card.append(el('p',`TOPIK ${q.exam_number}회`,'hu-smart-muted'))
  function addGroup(parent){
    if(!group)return
    if(group.instruction_ko)parent.append(rich('p',group.instruction_ko,'hu-smart-instruction'))
    if(group.passage_ko)parent.append(rich('div',formatExamFlow(group.passage_ko),'passage'))
    if(group.has_media)media(parent,attempt.attempt_id,'group',group.group_id,true)
  }
  if(shared){
    const reading=el('section','','hu-smart-shared')
    const members=attempt.questions.map((item,i)=>item.group_id===q.group_id?i+1:null).filter(v=>v!==null)
    reading.append(el('h3',`Đoạn văn chung · Câu ${members[0]}–${members.at(-1)}`))
    addGroup(reading);paper.append(reading)
  }else addGroup(card)
  if(q.instruction_ko)card.append(rich('p',q.instruction_ko,'hu-smart-instruction'))
  if(q.content_ko)card.append(rich('p',formatExamFlow(q.content_ko),'question-text'))
  if(q.has_media)media(card,attempt.attempt_id,'question',q.question_id,true)
  const options=el('div','','hu-smart-options')
  for(let n=1;n<=4;n++){
    const b=button('',()=>choose(q.question_id,n),'option')
    setRich(b,formatExamFlow(q['option_'+n]||''),`${['①','②','③','④'][n-1]} `)
    b.disabled=expired()||submitting
    options.append(b)
  }
  card.append(options)
  const clear=button('Bỏ chọn',()=>choose(q.question_id,null),'clear-answer hu-smart-secondary')
  clear.disabled=expired()||submitting
  card.append(clear)
  question.append(card);paper.append(question)
  const sidebar=el('aside','','hu-smart-sidebar')
  function drawDesktop(mode){
    navigatorMode=mode
    sidebar.replaceChildren(makeNavigator(mode,drawDesktop,navigateQuestion))
    updateLiveSummary()
  }
  middle.append(paper,sidebar)
  live.append(middle)
  const bottom=el('footer','','hu-smart-bottom')
  const prev=button('← Câu trước',()=>navigateQuestion(index-1),'hu-smart-secondary')
  prev.disabled=index===0
  const next=button('Câu tiếp theo →',()=>navigateQuestion(index+1),'hu-smart-primary')
  next.disabled=index===attempt.questions.length-1
  const open=button('Phiếu đáp án',openAnswerSheet,'hu-smart-open-sheet')
  const key=el('span','Phím 1–4 để chọn · ← → để chuyển câu','hu-smart-key-hint')
  bottom.append(prev,open,key,next)
  live.append(bottom)
  screen.append(live)
  drawDesktop(navigatorMode)
  updateLiveSummary()
  tick()
  if(shared){
    const reading=screen.querySelector('.hu-smart-shared')
    if(reading)reading.scrollTop=sharedScroll
    // On a narrow viewport, the passage stays above; continuing the same group
    // moves to the question, not the beginning of the passage again.
    if(skipShared && window.matchMedia('(max-width:1379px), (pointer:coarse)').matches) question.scrollIntoView({block:'start'})
  }
}

function confirmSmartSubmission(){
  const missing=attempt.questions.map((q,i)=>answers.get(q.question_id)==null?i+1:null).filter(v=>v!=null)
  const marks=attempt.questions.map((q,i)=>flagged.has(q.question_id)?i+1:null).filter(v=>v!=null)
  const total=attempt.questions.length
  if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal){
    return Promise.resolve(confirm(`Đã làm ${total-missing.length}/${total} câu. Chưa làm: ${missing.join(', ')}. Nộp bài?`))
  }
  const dlg=smartDialog(`Nộp bài khi đã làm ${total-missing.length}/${total} câu?`,'hu-smart-confirm')
  let approved=false, jumpTo=null
  const body=el('div','','hu-smart-confirm-body')
  body.append(el('p',missing.length?`Còn ${missing.length} câu bỏ trống. Bấm vào số để làm tiếp.`:'Bạn đã trả lời tất cả câu hỏi.'))
  function section(label,items,cls){
    if(!items.length)return
    body.append(el('h3',label))
    const grid=el('div','','hu-smart-confirm-grid')
    for(const n of items)grid.append(button(String(n),()=>{jumpTo=n-1;dlg.close()},cls))
    body.append(grid)
  }
  section('Chưa làm',missing,'hu-smart-secondary')
  section('Đã đánh dấu xem lại',marks,'hu-smart-confirm-mark')
  const actions=el('div','','hu-smart-confirm-actions')
  actions.append(button('Làm tiếp',()=>dlg.close(),'hu-smart-primary'),
    button('Nộp bài',()=>{approved=true;dlg.close()},'hu-smart-secondary'))
  dlg.append(body,actions)
  return new Promise(resolve=>{
    dlg.addEventListener('close',()=>{
      resolve(approved)
      if(jumpTo!==null)queueMicrotask(()=>navigateQuestion(jumpTo))
    },{once:true})
    dlg.showModal()
  })
}

async function submitAttempt() {
  if (!attempt || submitting) return
  if(confirming)return
  confirming=true
  let approved=false
  try { approved=await confirmSmartSubmission() }
  finally { confirming=false }
  if(!approved||!attempt)return
  submitting = true
  const id = attempt.attempt_id
  clearTimeout(saveTimer)
  renderQuestion()
  try {
    try { await flush() }
    catch (e) {
      if (e.code !== 'TIME_EXPIRED') throw e
      if (!confirm('Hết giờ. Nộp các đáp án đã lưu?')) return
    }
    const result = await api.submit(id)
    pending.clear()
    clearInterval(clock)
    attempt = null
    message(`Kết quả: ${result.score}/${result.max_score} điểm`)
    await review(id)
  } finally {
    submitting = false
    if (attempt) renderQuestion()
  }
}

// Translation view is only constructed from the already authorized review RPC.
// Decode sanitized legacy HTML as text and keep visual line breaks for headings.
function readingTranslationText(value){
  return rich('div',String(value??'')
    .replace(/<br\b[^>]*>/gi,'\n')
    .replace(/<\/(?:p|div|li)\s*>/gi,'$&\n')).textContent
}
function readingPairSource(value){
  return rich('div',formatExamFlow(value)
    .replace(/<br\b[^>]*>/gi,'\n')
    .replace(/<\/(?:p|div|li)\s*>/gi,'$&\n'))
}

// Preserve underlining on the Korean duplicate as well as in the original
// question above. Offsets are measured without layout whitespace.
function readingUnderlineOffsets(node){
  let offset=0;const spans=[]
  function walk(n,underlined=false){
    if(n.nodeType===3){
      const start=offset;offset+=n.textContent.replace(/\s/g,'').length
      if(underlined&&offset>start)spans.push([start,offset])
      return
    }
    for(const child of n.childNodes||[])walk(child,underlined||n.nodeName==='U')
  }
  walk(node)
  return spans
}
function readingKoPair(parent,text,spans,start){
  const node=el('div','','hu-bilingual-ko')
  if(!spans.length){node.textContent=text;parent.append(node);return}
  let offset=start,buffer='',active=false
  const flush=()=>{
    if(!buffer)return
    if(active)node.append(el('u',buffer))
    else node.append(document.createTextNode(buffer))
    buffer=''
  }
  for(const char of text){
    const mark=spans.some(([a,b])=>offset>=a&&offset<b)
    if(mark!==active){flush();active=mark}
    buffer+=char
    if(!/\s/u.test(char))offset+=char.length
  }
  flush();parent.append(node)
}
function readingPairBlock(root,label,source,translation,pairs=null){
  if(!translation&&!pairs)return false
  const sourceNode=readingPairSource(source||'')
  const ko=normalizeBilingual(sourceNode.textContent)
  const vi=readingTranslationText(translation||'')
  const verified=checkedBilingualPairs(ko,pairs)
  const fallback=vi||(Array.isArray(pairs)?pairs.map(x=>x?.vi||'').filter(Boolean).join(' '):'')
  if(!fallback&&!verified)return false
  const section=el('div','','hu-bilingual-section')
  if(label)section.append(el('h4',label,'hu-bilingual-label'))
  const structured=/<(?:table|ul|ol|li)\b/i.test(String(source||''))||
    /^\s*(?:[（(][가나다라ㄱㄴㄷㄹ][）)]|[①②③④])/m.test(sourceNode.textContent)
  // Do not flatten tables, numbered fragments or ordering questions.
  const rows=verified||(structured?[{ko,vi:fallback,grouped:true}]:alignBilingual(ko,fallback))
  const spans=readingUnderlineOffsets(sourceNode);let offset=0
  for(const row of rows){
    const pair=el('div','','hu-bilingual-pair')
    if(structured&&!verified){
      const original=readingPairSource(source)
      original.classList.add('hu-bilingual-ko');pair.append(original)
    } else if(row.ko) readingKoPair(pair,row.ko,spans,offset)
    if(row.vi)pair.append(el('div',row.vi,'hu-bilingual-vi'))
    if(row.grouped)pair.append(el('small','Bản dịch theo cụm câu','hu-bilingual-note'))
    section.append(pair);offset+=row.ko.replace(/\s/g,'').length
  }
  root.append(section)
  return true
}
function renderReadingTranslation(value,q,g){
  const root=el('div','','hu-bilingual-review')
  const keepOriginal=()=>{
    root.replaceChildren(richValue(value,'question-text'))
    return root
  }
  let structured=value
  if(typeof structured==='string'&&structured.trim().startsWith('{')){
    try{structured=JSON.parse(structured)}catch{}
  }
  let data
  if(structured&&typeof structured==='object'&&!Array.isArray(structured)){
    // Future authoring contract: explicit checked sentence pairs, never
    // reconstruct missing source or invent a translation.
    const allowed=new Set(['instruction_vi','group_instruction_vi','passage_vi','content_vi','options_vi','instruction_pairs','passage_pairs','content_pairs'])
    if(!Object.keys(structured).length||Object.keys(structured).some(k=>!allowed.has(k)))return keepOriginal()
    data={instruction:structured.instruction_vi||'',groupInstruction:structured.group_instruction_vi||'',
      passage:structured.passage_vi||'',content:structured.content_vi||'',options:structured.options_vi||[],
      instructionPairs:structured.instruction_pairs,passagePairs:structured.passage_pairs,contentPairs:structured.content_pairs,body:''}
    if(data.options&&!Array.isArray(data.options))return keepOriginal()
    if([data.instruction,data.groupInstruction,data.passage,data.content].some(v=>typeof v!=='string'))return keepOriginal()
  }else{
    data=parseReadingBilingual(readingTranslationText(value))
    if(!data)return keepOriginal()
  }
  const instruction=q.instruction_ko||g?.instruction_ko||''
  const passage=g?.passage_ko||''
  const content=q.content_ko||''
  if(!passage&&content&&!data.content&&!data.contentPairs&&(data.passage||data.passagePairs)){
    data.content=data.passage;data.contentPairs=data.passagePairs;data.passage='';data.passagePairs=null
  }
  if(data.body){
    if(passage&&!data.passage&&!data.content && content.trim()){
      // An unlabeled old translation may contain both the shared passage and
      // the insertion sentence: do not split by guessed lengths.
      data.passage=data.body
      data.combinedSource=passage+'\n\n'+content
    }else if(passage&&!data.passage)data.passage=data.body
    else if(content&&!data.content)data.content=data.body
    else if(!passage&&!content&&!data.instruction)data.instruction=data.body
    else return keepOriginal()
  }
  let drawn=false
  drawn=readingPairBlock(root,'Yêu cầu',g?.instruction_ko,data.groupInstruction)||drawn
  drawn=readingPairBlock(root,'Câu hỏi',instruction,data.instruction,data.instructionPairs)||drawn
  drawn=readingPairBlock(root,'Đoạn văn',data.combinedSource||passage,data.passage,data.passagePairs)||drawn
  drawn=readingPairBlock(root,'Nội dung',content,data.content,data.contentPairs)||drawn
  if(data.options?.length){
    if(data.options.length!==4||data.options.some(v=>typeof v!=='string'))return keepOriginal()
    const section=el('div','','hu-bilingual-section hu-bilingual-options')
    section.append(el('h4','Phương án','hu-bilingual-label'))
    for(let i=0;i<4;i++){
      const pair=el('div','','hu-bilingual-pair')
      const ko=rich('div','','hu-bilingual-ko')
      // Number belongs to the Korean option only. No correct-answer cue is
      // added by this translation view.
      setRich(ko,formatExamFlow(q['option_'+(i+1)]||''),['①','②','③','④'][i]+' ')
      pair.append(ko)
      if(data.options[i])pair.append(el('div',readingTranslationText(data.options[i]),'hu-bilingual-vi'))
      section.append(pair)
    }
    root.append(section);drawn=true
  }
  return drawn?root:keepOriginal()
}

async function review(id) {
  await leaveAttempt()
  const [data, paper] = await Promise.all([api.review(id), api.getAttempt(id)])
  screen.replaceChildren()
  screen.append(button('← Lịch sử làm bài', () => history()))
  const rows=data.review.slice()
  const state=r=>r.selected_option==null?'blank':r.is_correct?'correct':'wrong'
  const counts={all:rows.length,correct:0,wrong:0,blank:0}
  for(const r of rows)counts[state(r)]++
  const result=panel('Kết quả bài thi')
  result.classList.add('hu-review-result')
  result.append(el('strong',`${data.score}/${data.max_score} điểm`,'hu-result-score'))
  attachStudentName(result)
  const stats=el('div','','hu-result-stats')
  for(const [key,label] of [['correct','Câu đúng'],['wrong','Câu sai'],['blank','Bỏ trống']]){
    const box=el('div','','hu-stat '+key)
    box.append(el('strong',counts[key]),el('small',label))
    stats.append(box)
  }
  result.append(stats)
  const shortcuts=el('div','','hu-result-actions')
  shortcuts.append(button(`Chữa ${counts.wrong} câu sai`,()=>setFilter('wrong',true),'hu-review-wrong'),
    button('Xem toàn bộ câu',()=>setFilter('all',true)))
  shortcuts.firstChild.disabled=!counts.wrong
  result.append(shortcuts)
  const menu=panel('Chữa đề')
  menu.classList.add('hu-review-menu')
  const tabs=el('div','','hu-review-filters')
  menu.append(tabs)
  const selector=el('details','','hu-review-selector')
  selector.open=true
  selector.append(el('summary','Chọn câu muốn xem'))
  const numbers=el('div','','hu-review-numbers')
  selector.append(numbers)
  menu.append(selector)
  const content=el('div','','hu-review-content')
  screen.append(content)
  let filter='all', current=0
  const filtered=()=>rows.filter(r=>filter==='all'||state(r)===filter)
  const labels={all:'Tất cả',wrong:'Câu sai',correct:'Câu đúng',blank:'Bỏ trống'}
  function setFilter(value,scroll=false){
    filter=value;current=0;draw()
    if(scroll)menu.scrollIntoView({block:'start'})
  }
  function go(i){
    current=i;draw()
    content.scrollIntoView({block:'start'})
  }
  function draw(){
    const subset=filtered()
    tabs.replaceChildren()
    for(const key of ['all','wrong','correct','blank']){
      const b=button(`${labels[key]} (${counts[key]})`,()=>setFilter(key),'hu-filter '+key)
      b.setAttribute('aria-pressed',String(filter===key))
      tabs.append(b)
    }
    numbers.replaceChildren()
    subset.forEach((r,i)=>{
      const b=button(String(r.display_order),()=>go(i),'hu-review-number '+state(r))
      b.setAttribute('aria-current',String(i===current))
      b.setAttribute('aria-label',`Câu ${r.display_order} · ${labels[state(r)]}`)
      numbers.append(b)
    })
    content.replaceChildren()
    if(!subset.length){content.append(el('p','Không có câu trong nhóm này.'));return}
    const r=subset[current]
    const q=paper.questions.find(q=>q.question_id===r.question_id)
    const p=panel(`Câu ${r.display_order} · ${labels[state(r)]}`,content)
    const master = q && readMasterReview(r.translation_vi, q.question_id)
    if(master){
      const g=paper.groups.find(g=>g.group_id===q.group_id)
      p.append(renderMasterReview({p:master,q,g,r,attemptId:id,rich,media}))
    } else {
    if(q){
      const g=paper.groups.find(g=>g.group_id===q.group_id)
      if(g?.instruction_ko)p.append(rich('p',g.instruction_ko,'hu-smart-instruction'))
      if(g?.passage_ko)p.append(rich('div',formatExamFlow(g.passage_ko),'passage'))
      if(g?.has_media)media(p,id,'group',g.group_id)
      if(q.instruction_ko)p.append(rich('p',q.instruction_ko,'hu-smart-instruction'))
      p.append(rich('p',formatExamFlow(q.content_ko||''),'question-text'))
      if(q.has_media)media(p,id,'question',q.question_id)
      for(let n=1;n<=4;n++){
        const cls='hu-review-option '+(n===r.correct_option?'correct':n===r.selected_option?'wrong':'')
        const option=rich('div','',cls)
        setRich(option,formatExamFlow(q['option_'+n]||''),`${['①','②','③','④'][n-1]} `)
        if(n===r.correct_option)option.append(el('small','✓ Đáp án đúng'))
        if(n===r.selected_option)option.append(el('small','Bạn đã chọn'))
        p.append(option)
      }
    }
    p.append(el('p',`Bạn chọn: ${r.selected_option??'Bỏ trống'} · Đáp án: ${r.correct_option}`,'hu-review-answer'))
    for(const [key,label] of [
      ['explanation_vi','Giải thích'],['translation_vi','Dịch nghĩa'],['vocabulary','Từ vựng'],
      ['grammar','Ngữ pháp'],['option_analysis','Phân tích phương án'],['exam_tip','Mẹo làm bài']
    ]){
      if(!r[key])continue
      const detail=el('details','','hu-review-detail')
      detail.open=key==='explanation_vi'
      detail.append(el('summary',label),key==='translation_vi'&&q
        ?renderReadingTranslation(r[key],q,paper.groups.find(g=>g.group_id===q.group_id))
        :richValue(r[key],key==='explanation_vi'?'question-text legacy-explanation':'question-text'))
      p.append(detail)
    }
    }
    const nav=el('div','','hu-review-nav')
    const prev=button('← Trước',()=>go(current-1))
    const next=button('Tiếp →',()=>go(current+1))
    prev.disabled=current===0
    next.disabled=current===subset.length-1
    nav.append(prev,el('span',`${current+1}/${subset.length}`),next)
    content.append(nav)
    if(subset.length>1)content.append(button('↑ Chọn câu khác',()=>menu.scrollIntoView({block:'start'}),'hu-review-jump'))
  }
  draw()
}

async function history(offset = 0) {
  await leaveAttempt()
  const data = await api.history(20, offset)
  screen.replaceChildren()
  const p = panel('학습 기록 – Lịch sử làm bài')
  if (!data.attempts.length)
    p.append(el('p', 'Chưa có lịch sử làm bài.'))
  for (const a of data.attempts) {
    const card = panel(title(a), p)
    card.append(el('p',
      new Date(a.started_at).toLocaleString('vi-VN')
    ))
    if (a.status === 'submitted') {
      card.append(el('p', `${a.score}/${a.max_score} điểm`))
      if (a.content_available)
        card.append(button('Xem lại · 복습',
          () => review(a.attempt_id)))
    } else if (a.status === 'in_progress' && a.content_available) {
      card.append(button('Tiếp tục · 이어서 풀기',
        () => loadAttempt(a.attempt_id,title(a))))
    } else {
      card.append(el('p', 'Bài thi không còn khả dụng.'))
    }
  }
  if (offset > 0)
    p.append(button('Trang trước', () => history(offset - 20)))
  if (offset + 20 < data.total)
    p.append(button('Trang sau', () => history(offset + 20)))
}

async function progress() {
  await leaveAttempt()
  const data = await api.progress()
  screen.replaceChildren()
  const s = data.summary
  const p = panel('학습 현황 – Tiến độ học tập')
  for (const [label, value] of [
    ['Số bài đã nộp', s.submitted_attempts],
    ['Tổng số câu', s.total_questions],
    ['Số câu đúng', s.total_correct],
    ['Điểm trung bình', `${s.average_score_percent}%`],
    ['Điểm cao nhất', `${s.best_score_percent}%`],
    ['Tỷ lệ chính xác', `${s.accuracy_percent}%`]
  ]) {
    p.append(el('p', `${label}: ${value}`))
  }
  for (const t of data.reading_types || []) {
    const card = panel(title(t), p)
    card.append(el('p',
      `Đúng ${t.correct_count}/${t.total_questions} câu · ${t.accuracy_percent ?? '—'}%`
    ))
  }
}

for (const [id, fn] of [
  ['catalog', catalog],
  ['history', () => history()],
  ['progress', progress]
]) {
  $(id).addEventListener('click', async () => {
    if (busy || submitting) return
    busy = true
    try { await fn() }
    catch (e) { error(e) }
    finally { busy = false }
  })
}

$('logout').addEventListener('click', async () => {
  if (submitting || busy) return
  try {
    await leaveAttempt()
    logout()
    message('Đã đăng xuất.')
  } catch (e) { error(e) }
})

window.addEventListener('keydown',e=>{
  if(!attempt || !screen.querySelector('.hu-smart-live') || screen.querySelector('dialog[open]') ||
    submitting || confirming || e.repeat || e.ctrlKey || e.metaKey || e.altKey ||
    e.target?.closest?.('input,textarea,select,[contenteditable]'))return
  if(['1','2','3','4'].includes(e.key)){
    e.preventDefault()
    choose(attempt.questions[index].question_id,Number(e.key))
  }else if(e.key==='ArrowLeft'&&index>0){
    e.preventDefault(); navigateQuestion(index-1)
  }else if(e.key==='ArrowRight'&&index<attempt.questions.length-1){
    e.preventDefault(); navigateQuestion(index+1)
  }
})

window.addEventListener('beforeunload', e => {
  if (pending.size || saving) {
    e.preventDefault()
    e.returnValue = ''
  }
})

async function init() {
  try {
    if (await api.validate()) await openWorkspace()
  } catch (e) { error(e) }
}

init()

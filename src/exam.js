import { attachStudentName } from './student-identity.js'
import '@fontsource-variable/noto-sans-kr'
import './exam.css'
import './huongiu-ui.css'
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
    p.append(button('Luyện tập',()=>start('practice',t.id)))
  }
}

async function listExams(collection) {
  const data = await api.listExams(collection.id)
  screen.replaceChildren()
  screen.append(button('Quay lại · 뒤로', catalog))
  const p = panel(title(collection))
  const grid = el('div', '', 'grid')
  p.append(grid)

  for (const exam of data.exams) {
    const card = panel(title(exam), grid)
    card.append(el('p',
      `${exam.total_questions} câu · ${exam.duration_minutes} phút · ${exam.total_score} điểm`
    ))
    card.append(button('Làm bài · 시험 시작',
      () => start('exam', exam.id)))
  }
}

async function start(mode, id) {
  if (busy) return
  if (!confirm('Bạn có muốn bắt đầu bài thi này?')) return
  busy = true
  try {
    const result = mode === 'exam'
      ? await api.startExam(id)
      : await api.startPractice(id)
    await loadAttempt(result.attempt_id)
  } finally { busy = false }
}

async function loadAttempt(id) {
  await leaveAttempt()
  const data = await api.getAttempt(id)
  if (data.status === 'submitted') {
    await review(id)
    return
  }
  attempt = data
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
    timer.textContent = 'Không giới hạn thời gian'
    return
  }
  const seconds = Math.max(0,
    Math.ceil((deadline - performance.now()) / 1000))
  timer.textContent =
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  if (seconds === 0) {
    screen.querySelectorAll('.option, .clear-answer')
      .forEach(b => b.disabled = true)
    clearInterval(clock)
    message('Hết giờ. Hãy nộp bài với đáp án đã lưu.')
  }
}

function choose(id, value) {
  if (!attempt || expired() || submitting) return
  answers.set(id, value)
  pending.set(id, value)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    flush().catch(error)
  }, 600)
  // Update selections in place so that loaded question images and scroll are preserved.
  screen.querySelectorAll('.option').forEach((b,i)=>{
    b.classList.toggle('selected',value===i+1)
    b.setAttribute('aria-pressed',String(value===i+1))
  })
  updateLiveSummary()
}
function updateLiveSummary(){
  const total=attempt.questions.length
  const done=[...answers.values()].filter(v=>v!=null).length
  const label=$('hu-live-count')
  if(label)label.textContent=`Đã trả lời ${done}/${total} câu`
  const meter=$('hu-live-progress')
  if(meter){meter.max=total;meter.value=done}
  screen.querySelectorAll('.exam-toolbar .numbers button').forEach((b,i)=>{
    b.classList.toggle('selected',answers.get(attempt.questions[i].question_id)!=null)
    b.classList.toggle('hu-flagged',flagged.has(attempt.questions[i].question_id))
  })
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

    message('Đã lưu đáp án · 저장 완료')
  })

  try {
    await saving
  } finally {
    saving = null
  }
}

function media(parent, id, kind, mediaId) {
  const load = button('Hiển thị ảnh · 이미지 보기',
    async () => {
      const data = await api.media(id, kind, mediaId)
      const img = el('img')
      img.alt = 'Hình ảnh câu hỏi'
      img.referrerPolicy = 'no-referrer'
      img.addEventListener('error', () => {
        img.replaceWith(load)
        message('Không tải được ảnh. Hãy thử lại.')
      })
      img.src = data.signed_url
      load.replaceWith(img)
    })
  parent.append(load)
}

function renderQuestion() {
  if (!attempt) return
  const q = attempt.questions[index]
  if (!q) return

  screen.replaceChildren()
  const bar = el('div', '', 'exam-toolbar')
  const timer = el('strong')
  timer.id = 'timer'
  bar.append(timer)
  const answered = [...answers.values()]
    .filter(v => v != null).length
  const count=el('p',`Đã trả lời ${answered}/${attempt.questions.length} câu`)
  count.id='hu-live-count'
  const track=el('progress')
  track.id='hu-live-progress';track.max=attempt.questions.length;track.value=answered
  track.setAttribute('aria-label','Tiến độ làm bài')
  bar.append(count,track)
  const numbers = el('div', '', 'numbers')
  attempt.questions.forEach((item, i) => {
    const b = button(String(i + 1), () => {
      index = i
      renderQuestion()
      if (window.matchMedia('(max-width: 768px)').matches) {
        screen.scrollIntoView({ block: 'start' })
      }
    }, answers.get(item.question_id) != null
      ? 'selected' : '')
    b.setAttribute('aria-current',
      i === index ? 'true' : 'false')
    b.classList.toggle('hu-flagged',flagged.has(item.question_id))
    numbers.append(b)
  })
  const toggle = button(
    `Danh sách câu (${attempt.questions.length}) ▾`,
    () => {
      const opened = bar.classList.toggle('numbers-open')
      toggle.setAttribute('aria-expanded', String(opened))
      toggle.textContent = opened
        ? 'Thu gọn danh sách câu ▴'
        : `Danh sách câu (${attempt.questions.length}) ▾`
    },
    'mobile-number-toggle'
  )
  numbers.id = 'exam-question-numbers'
  toggle.setAttribute('aria-controls', numbers.id)
  toggle.setAttribute('aria-expanded', 'false')
  bar.append(toggle, numbers)
  screen.append(bar)

  const p = panel(
    `Câu ${index + 1} · 문항 ${q.question_number}`
  )
  const flag=button('',()=>{
    if(flagged.has(q.question_id))flagged.delete(q.question_id)
    else flagged.add(q.question_id)
    updateFlag()
    updateLiveSummary()
  },'hu-flag')
  function updateFlag(){
    const active=flagged.has(q.question_id)
    flag.textContent=active?'⚑ Đã đánh dấu':'⚐ Đánh dấu xem lại'
    flag.setAttribute('aria-pressed',String(active))
  }
  updateFlag()
  p.append(flag)
  if (q.exam_number) {
    p.append(el('p', `TOPIK ${q.exam_number}회`))
  }
  const group = attempt.groups.find(
    g => g.group_id === q.group_id
  )
  if (group) {
    if (group.instruction_ko)
      p.append(rich('p', group.instruction_ko))
    if (group.passage_ko)
      p.append(rich('div', group.passage_ko, 'passage'))
    if (group.has_media)
      media(p, attempt.attempt_id, 'group', group.group_id)
  }
  if (q.instruction_ko)
    p.append(rich('p', q.instruction_ko))
  if (q.content_ko)
    p.append(rich('p', q.content_ko, 'question-text'))
  if (q.has_media)
    media(p, attempt.attempt_id, 'question', q.question_id)

  for (let n = 1; n <= 4; n++) {
    const selected = answers.get(q.question_id) === n
    const b = button(
      `${['①','②','③','④'][n - 1]} `,
      () => choose(q.question_id, n),
      `option ${selected ? 'selected' : ''}`
    )
    setRich(b, q['option_' + n] || '',
      `${['①','②','③','④'][n - 1]} `)
    b.setAttribute('aria-pressed', String(selected))
    b.disabled = expired() || submitting
    p.append(b)
  }

  const clear = button('Bỏ chọn · 선택 취소',
    () => choose(q.question_id, null), 'clear-answer')
  clear.disabled = expired() || submitting
  p.append(clear)

  const actions = el('div', '', 'actions exam-live-actions')
  const prev = button('Câu trước · 이전', () => {
    index--
    renderQuestion()
    if (window.matchMedia('(max-width: 768px)').matches) {
      screen.scrollIntoView({ block: 'start' })
    }
  })
  prev.disabled = index === 0
  const next = button('Câu sau · 다음', () => {
    index++
    renderQuestion()
    if (window.matchMedia('(max-width: 768px)').matches) {
      screen.scrollIntoView({ block: 'start' })
    }
  })
  next.disabled = index === attempt.questions.length - 1
  actions.append(prev, next,
    button('Lưu bài', flush),
    button('Nộp bài', submitAttempt,'hu-submit'))
  p.append(actions)
  tick()
}

async function submitAttempt() {
  if (!attempt || submitting) return
  const missing=attempt.questions.map((q,i)=>answers.get(q.question_id)==null?i+1:null).filter(v=>v!=null)
  const summary=`Đã trả lời ${attempt.questions.length-missing.length}/${attempt.questions.length} câu.
`+
    (missing.length?`Chưa trả lời: ${missing.join(', ')}.
`:'')+
    `Đánh dấu xem lại: ${flagged.size} câu.
Bạn chắc chắn muốn nộp bài?`
  if (!confirm(summary)) return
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
    if(q){
      const g=paper.groups.find(g=>g.group_id===q.group_id)
      if(g?.instruction_ko)p.append(rich('p',g.instruction_ko))
      if(g?.passage_ko)p.append(rich('div',g.passage_ko,'passage'))
      if(g?.has_media)media(p,id,'group',g.group_id)
      p.append(rich('p',q.instruction_ko||''))
      p.append(rich('p',q.content_ko||'','question-text'))
      if(q.has_media)media(p,id,'question',q.question_id)
      for(let n=1;n<=4;n++){
        const cls='hu-review-option '+(n===r.correct_option?'correct':n===r.selected_option?'wrong':'')
        const option=rich('div','',cls)
        setRich(option,q['option_'+n]||'',`${['①','②','③','④'][n-1]} `)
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
      detail.append(el('summary',label),richValue(r[key],key==='explanation_vi'?'question-text legacy-explanation':'question-text'))
      p.append(detail)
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
        () => loadAttempt(a.attempt_id)))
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

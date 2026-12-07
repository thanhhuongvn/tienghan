import '@fontsource-variable/noto-sans-kr'
import './exam.css'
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
    INVALID_SESSION: 'Phiên đăng nhập không hợp lệ.',
    ACCESS_CODE_REJECTED: 'Mã truy cập không hợp lệ.',
    CONTENT_UNAVAILABLE: 'Nội dung chưa được mở.',
    TIME_EXPIRED: 'Đã hết thời gian làm bài.',
    NETWORK_ERROR: 'Không thể kết nối máy chủ.',
    REQUEST_TIMEOUT: 'Kết nối quá thời gian.'
  }
  message(labels[e.code] || e.message || 'Có lỗi xảy ra.')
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
  const [data, types] = await Promise.all([
    api.catalog(), api.listTypes()
  ])
  message('')

  const official = panel('01. 기출문제 – Đề thi chính thức')
  const mock = panel('02. 모의고사 – Đề thi thử nội bộ')

  for (const [category, parent] of [
    ['official', official], ['mock', mock]
  ]) {
    const collections = data.collections.filter(
      c => c.category === category
    )
    if (!collections.length) {
      parent.append(el('p', 'Chưa có bộ đề được mở.'))
    }
    for (const c of collections) {
      parent.append(button(
        `${title(c)} (${c.exam_count} đề)`,
        () => listExams(c)
      ))
    }
  }

  const practice = el('div', '', 'panel')
  official.append(practice)
  practice.append(el('h3',
    '유형별 연습 – Luyện đề theo dạng'))
  if (!types.types.length) {
    practice.append(el('p', 'Chưa có dạng bài được mở.'))
  }
  const grid = el('div', '', 'grid')
  practice.append(grid)

  for (const t of types.types) {
    const p = panel(title(t), grid)
    p.append(el('p',
      `Câu ${t.first_question}–${t.last_question} · ${t.question_count} câu`
    ))
    if (t.strategy_vi) p.append(rich('p', t.strategy_vi))
    p.append(button('Luyện tập · 연습 시작', async () => {
      await start('practice', t.id)
    }))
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
  renderQuestion()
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
  bar.append(el('p',
    `Đã trả lời ${answered}/${attempt.questions.length} câu`
  ))
  const numbers = el('div', '', 'numbers')
  attempt.questions.forEach((item, i) => {
    const b = button(String(i + 1), () => {
      index = i
      renderQuestion()
      if (window.matchMedia('(max-width: 768px)').matches) {
        screen.querySelector('.exam-toolbar')
          ?.scrollIntoView({ block: 'start' })
      }
    }, answers.get(item.question_id) != null
      ? 'selected' : '')
    b.setAttribute('aria-current',
      i === index ? 'true' : 'false')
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

  const actions = el('div', '', 'actions')
  const prev = button('Câu trước · 이전', () => {
    index--
    renderQuestion()
    if (window.matchMedia('(max-width: 768px)').matches) {
      screen.querySelector('.exam-toolbar')
        ?.scrollIntoView({ block: 'start' })
    }
  })
  prev.disabled = index === 0
  const next = button('Câu sau · 다음', () => {
    index++
    renderQuestion()
    if (window.matchMedia('(max-width: 768px)').matches) {
      screen.querySelector('.exam-toolbar')
        ?.scrollIntoView({ block: 'start' })
    }
  })
  next.disabled = index === attempt.questions.length - 1
  actions.append(prev, next,
    button('Lưu bài · 저장', flush),
    button('Nộp bài · 제출', submitAttempt))
  p.append(actions)
  tick()
}

async function submitAttempt() {
  if (!attempt || submitting) return
  if (!confirm('Bạn chắc chắn muốn nộp bài?')) return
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
  const [data, paper] = await Promise.all([
    api.review(id), api.getAttempt(id)
  ])
  screen.replaceChildren()
  screen.append(button('Về lịch sử · 학습 기록', () => history()))
  const result = panel('Kết quả · 시험 결과')
  result.append(el('h3', `${data.score}/${data.max_score} điểm`))
  result.append(el('p',
    `Đúng ${data.correct_count}/${data.total_questions} câu`
  ))
  for (const r of data.review) {
    const q = paper.questions.find(
      q => q.question_id === r.question_id
    )
    const p = panel(`Câu ${r.display_order} · ${r.is_correct ? 'Đúng' : 'Sai hoặc bỏ trống'}`)
    if (q) {
      const g = paper.groups.find(
        g => g.group_id === q.group_id
      )
      if (g?.instruction_ko)
        p.append(rich('p', g.instruction_ko))
      if (g?.passage_ko)
        p.append(rich('p', g.passage_ko, 'passage'))
      if (g?.has_media)
        media(p, id, 'group', g.group_id)
      p.append(rich('p', q.instruction_ko || ''))
      p.append(rich('p', q.content_ko || '', 'question-text'))
      if (q.has_media)
        media(p, id, 'question', q.question_id)
      for (let n = 1; n <= 4; n++) {
        const option = rich('div', '',
          n === r.correct_option ? 'correct' : '')
        setRich(option, q['option_'+n] || '',
          `${['①','②','③','④'][n-1]} `)
        p.append(option)
      }
    }
    p.append(el('p',
      `Bạn chọn: ${r.selected_option ?? 'Bỏ trống'} · Đáp án: ${r.correct_option}`
    ))
    for (const [key, label] of [
      ['translation_vi', 'Dịch nghĩa'],
      ['explanation_vi', 'Giải thích'],
      ['vocabulary', 'Từ vựng'],
      ['grammar', 'Ngữ pháp'],
      ['option_analysis', 'Phân tích phương án'],
      ['exam_tip', 'Mẹo làm bài']
    ]) {
      if (r[key]) {
        p.append(el('h3', label))
        p.append(richValue(
          r[key],
          key === 'explanation_vi'
            ? 'question-text legacy-explanation'
            : 'question-text'
        ))
      }
    }
  }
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

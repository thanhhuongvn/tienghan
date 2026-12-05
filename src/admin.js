import '@fontsource-variable/noto-sans-kr'
import './admin.css'
import { supabase } from './supabase-client.js'

const $ = id => document.getElementById(id)
let codes = []
let busy = false
let authorized = false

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
    ? new Date(value).toLocaleString('vi-VN')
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

  const search = $('search').value.trim().toLowerCase()
  const filter = $('status-filter').value
  const list = $('code-list')
  list.replaceChildren()

  const filtered = codes.filter(c =>
    String(c.student_label ?? '').toLowerCase().includes(search)
    && (!filter || c.status === filter)
  )

  for (const c of filtered) {
    const row = document.createElement('tr')
    cell(row, c.student_label)
    cell(row, c.code_hint ? '••••' + c.code_hint : '—')
    cell(row, c.duration_months + ' tháng')
    cell(row, date(c.activated_at))
    cell(row, date(c.expires_at))
    cell(row, statusNames[c.status] ?? c.status)
    const actions = cell(row, '')

    if (c.status !== 'revoked') {
      action(actions, 'Gia hạn', () => extend(c), 'secondary')
      action(actions, 'Thu hồi', () => revoke(c), 'danger')
    }
    list.append(row)
  }

  if (!filtered.length) {
    const row = document.createElement('tr')
    const td = cell(row, 'Không có mã truy cập phù hợp.')
    td.colSpan = 7
    list.append(row)
  }
}

async function loadCodes() {
  const data = await rpc('list_access_codes')
  if (!Array.isArray(data)) {
    throw new Error('Invalid admin response')
  }
  codes = data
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
    const data = await rpc('create_access_code', {
      p_student_label: student,
      p_duration_months: Number($('duration').value)
    })
    if (!data?.access_code) throw new Error('Invalid code response')
    $('new-code').textContent = data.access_code
    $('new-code-panel').hidden = false
    $('student').value = ''
    message('Đã tạo mã truy cập. Hãy sao chép và lưu mã.')
    await loadCodes()
  })
})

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

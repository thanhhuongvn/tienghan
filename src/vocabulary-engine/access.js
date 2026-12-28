import {
  activateExamCode,
  validateExamSession
} from '../exam-api.js'

export const ACCESS_POLICY = Object.freeze({
  legacyReading: 'public',
  vocabularyDefault: 'member',
  hanjaMindmap: 'member',
  exam: 'member'
})

export function requiresAccess(bookId) {
  return Boolean(bookId) &&
    ACCESS_POLICY.vocabularyDefault === 'member'
}

export async function checkAccess() {
  return validateExamSession()
}

export function renderAccessGate(root, vi, onSuccess, isCurrent) {
  const tr = (ko, vn) => vi ? vn : ko
  const make = (tag, text = '') => {
    const e = document.createElement(tag)
    e.textContent = text
    return e
  }

  const panel = make('section')
  panel.className = 'v23-access-panel'

  const title = make('h2',
    tr('🔒 학습 이용권 인증', '🔒 Kích hoạt quyền học tập'))

  const desc = make('p', tr(
    'TOPIK 시험과 동일한 이용권을 사용하세요.',
    'Sử dụng chung mã truy cập với hệ thống luyện thi TOPIK.'
  ))

  const form = make('form')
  const input = make('input')
  input.type = 'password'
  input.required = true
  input.autocomplete = 'off'
  input.placeholder = tr('이용권 코드', 'Nhập mã truy cập')
  input.setAttribute('aria-label', input.placeholder)

  const submit = make('button',
    tr('인증하기', 'Kích hoạt'))
  submit.type = 'submit'

  const status = make('p')
  status.setAttribute('role', 'status')

  const back = make('a',
    tr('← 어휘 학습관', '← Thư viện từ vựng'))
  back.href = '#vocabulary'

  form.append(input, submit)
  panel.append(title, desc, form, status, back)
  root.replaceChildren(panel)

  form.onsubmit = async event => {
    event.preventDefault()
    if (submit.disabled || !isCurrent()) return

    submit.disabled = true
    status.textContent = tr(
      '인증 중…', 'Đang kiểm tra mã…')

    try {
      await activateExamCode(input.value)

      if (!await validateExamSession()) {
        throw new Error('INVALID_SESSION')
      }

      input.value = ''
      if (isCurrent()) onSuccess()
    } catch (error) {
      if (!isCurrent()) return
      status.textContent = /DEVICE_LIMIT|DEVICE_MISMATCH/.test(error.message) ? tr('등록 기기 한도에 도달했습니다.','Mã đã đủ 3 thiết bị. Liên hệ giáo viên để đặt lại thiết bị.') : error.status === 429
        ? tr('잠시 후 다시 시도하세요.',
             'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.')
        : error.status === 0 || error.status >= 500
        ? tr('연결을 확인하세요.',
             'Không thể kết nối. Vui lòng thử lại.')
        : tr('이용권을 확인하세요.',
             'Mã không hợp lệ hoặc đã hết hiệu lực.')
    } finally {
      submit.disabled = false
    }
  }
}

import DOMPurify from 'dompurify'

const allowedTags = [
  'u', 'b', 'strong', 'i', 'em',
  'br', 'p', 'div', 'span',
  'ul', 'ol', 'li', 'sub', 'sup',
  's', 'del', 'mark', 'hr',
  'table', 'thead', 'tbody',
  'tr', 'td', 'th'
]

export function setRich(node, value, prefix = '') {
  const fragment = DOMPurify.sanitize(
    (node.classList.contains('legacy-explanation')
      ? normalizeLegacyExplanation(value)
      : String(value ?? ''))
      .replace(/\r\n?/g, '\n')
      .replace(/\n(?:[ \t]*\n){2,}/g, '\n\n'),
    {
      ALLOWED_TAGS: allowedTags,
      ALLOWED_ATTR: [],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      RETURN_DOM_FRAGMENT: true
    }
  )

  node.classList.add('exam-rich')
  node.replaceChildren(
    document.createTextNode(prefix),
    fragment
  )
  return node
}

export function rich(tag, value = '', cls = '') {
  const node = document.createElement(
    tag === 'p' ? 'div' : tag
  )
  if (cls) node.className = cls
  return setRich(node, value)
}

export function richValue(value, cls = '') {
  if (value === null || typeof value !== 'object') {
    return rich('div', value, cls)
  }

  const root = document.createElement('div')
  root.className = `exam-rich rich-structured ${cls}`

  for (const [key, item] of Object.entries(value)) {
    const row = document.createElement('div')
    row.className = 'rich-entry'

    if (!Array.isArray(value)) {
      const label = document.createElement('strong')
      label.textContent = `${key}: `
      row.append(label)
    }

    row.append(richValue(item))
    root.append(row)
  }

  return root
}


// V1.0.1: Legacy explanation formatting
function normalizeLegacyExplanation(value) {
  const text = String(value ?? '')

  if (!/white-space\s*:\s*pre-wrap/i.test(text)) {
    return text
  }

  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const output = []

  function language(line) {
    const ko = (line.match(/[가-힣]/g) || []).length
    const latin = (line.match(/[A-Za-zÀ-ỹ]/g) || []).length
    return ko > latin ? 'ko' : latin ? 'vi' : 'other'
  }

  function boundary(line) {
    return /^(?:[①②③④◆※▶→•]|[(][가나다라][)]|Đáp án|Câu\s+\d+|Câu tiếng Hàn|Nghĩa|Dịch tiếng Việt|Giải thích|Từ mới|Từ vựng|Ngữ pháp|Mẹo|Bước\s+\d+|[-+]\s|-\S)/i.test(line)
  }

  for (const raw of lines) {
    const line = raw.trim()

    if (!line) {
      if (output.length && output.at(-1) !== '') {
        output.push('')
      }
      continue
    }

    const previous = output.at(-1) || ''

    const join =
      previous &&
      !boundary(line) &&
      !/[.!?。？！]$/.test(previous) &&
      !/[<>]/.test(previous + line) &&
      !/^\d+$/.test(line) &&
      !/^\d+$/.test(previous) &&
      language(previous) === language(line) &&
      language(line) !== 'other'

    if (join) {
      output[output.length - 1] += ' ' + line
    } else {
      output.push(line)
    }
  }

  return output.join('\n')
    .replace(/먼저\s+스마트\s+폰을\s+사용하면/g,
             '먼저 스마트폰을 사용하면')
}

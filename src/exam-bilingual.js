// HUONGIU bilingual display. No requests, answer data or source mutations.
export const normalizeBilingual = value => String(value ?? '')
  .replace(/[\s\u0085\u2028\u2029\u00a0\u2007\u202f]+/gu, ' ').trim()

// Keep decimals, abbreviations and hesitation inside their sentence. A labelled
// underline after an ellipsis can start a new sentence in legacy reading data.
export function bilingualSentences(value) {
  const text = normalizeBilingual(value)
  if (!text) return []
  const parts = []
  let start = 0
  for (const m of text.matchAll(/[.!?。！？…]+["'’”」』)\]]*(?=\s|$)/gu)) {
    const end = m.index + m[0].length
    const marks = m[0].match(/^[.!?。！？…]+/u)?.[0] || ''
    if (/^(?:\.{2,}|…+)$/u.test(marks) && end < text.length &&
        !/^\s+\[(?:Gạch chân|Phần gạch chân|밑줄)\]/iu.test(text.slice(end))) continue
    if (marks === '.' && end < text.length &&
        /(?:\b[A-Z]|\b(?:TP|TS|PGS|GS|ThS|Mr|Mrs|Dr|Ms|v\.v|Q|P|VD))$/u.test(text.slice(0, m.index))) continue
    // Do not treat a numbered list item (1. ...) as a sentence.
    if (marks === '.' && /^\s*\d+$/.test(text.slice(start,m.index))) continue
    const part = text.slice(start,end).trim()
    if (part) parts.push(part)
    start = end
  }
  const tail = text.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

// Legacy translations are ordered paragraphs, not verified sentence mappings.
// Pair only when sentence counts and question boundaries agree. Otherwise keep
// both full groups (or explicitly supplied source pairs) rather than guess.
export function alignBilingual(ko, vi) {
  const korean = normalizeBilingual(ko), vietnamese = normalizeBilingual(vi)
  const k = bilingualSentences(korean), v = bilingualSentences(vietnamese)
  const question = s => /[?？]["'’”」』)\]]*$/u.test(s)
  if (k.length && k.length === v.length && k.every((s,i) => question(s) === question(v[i]))) {
    return k.map((s,i) => ({ko:s, vi:v[i], grouped:false}))
  }
  return [{ko:korean, vi:vietnamese, grouped:Math.max(k.length,v.length)>1}]
}

// For new reading/ listening content, authors may provide exact, reviewed
// {ko,vi} pairs. Reject a mapping if any original Korean text is omitted.
export function checkedBilingualPairs(source, pairs) {
  if (!Array.isArray(pairs) || !pairs.length || pairs.some(p =>
      !p || typeof p.ko !== 'string' || !p.ko.trim() ||
      typeof p.vi !== 'string' || !p.vi.trim())) return null
  const canon = s => normalizeBilingual(s).replace(/\s/g, '')
  if (canon(source) !== canon(pairs.map(p=>p.ko).join(' '))) return null
  return pairs.map(p=>({ko:normalizeBilingual(p.ko),vi:normalizeBilingual(p.vi),grouped:false}))
}

// Recognize legacy reading payloads such as:
// Yêu cầu: ...\n\n[body]\n\nPhương án\n① ...\n② ...\n③ ...\n④ ...
// Preserve unrecognized structures by returning null; callers display original.
export function parseReadingBilingual(value) {
  if (typeof value !== 'string') return null
  const raw = value.replace(/\r\n?|[\u2028\u2029]/g,'\n').trim()
  if (!raw) return null
  const result = {instruction:'', passage:'', content:'', body:'', options:[]}
  let body = raw
  // Only identify an option section explicitly labeled or four ordered markers
  // at line boundaries; never confuse circled digits inside the passage.
  const optionsHeading = /(?:^|\n)\s*(?:Các\s+)?Phương án(?:\s+trả lời)?\s*:?\s*(?:\n|(?=[①1]))/iu.exec(body)
  let tail = ''
  if (optionsHeading) {
    tail=body.slice(optionsHeading.index+optionsHeading[0].length).trim()
    body=body.slice(0,optionsHeading.index).trim()
  } else {
    const first=/(?:^|\n)\s*①\s*/u.exec(body)
    if (first) {tail=body.slice(first.index).trim();body=body.slice(0,first.index).trim()}
  }
  if (tail) {
    const marks=[...tail.matchAll(/(?:^|\n)\s*([①②③④]|[1-4][.)])\s*/gu)]
    if (marks.length!==4 || marks.some((m,i)=>!([['①','1.','1)'],['②','2.','2)'],['③','3.','3)'],['④','4.','4)']][i].includes(m[1]))) || tail.slice(0,marks[0].index).trim()) return null
    result.options=marks.map((m,i)=>tail.slice(m.index+m[0].length,marks[i+1]?.index??tail.length).trim())
    if (result.options.some(v=>!v)) return null
  } else if (optionsHeading) return null
  // Headings explicitly mark sections. A line starting with a heading is
  // retained as its own section; the remaining unlabeled text is the body.
  const sections=[...body.matchAll(/(?:^|\n)\s*(Yêu cầu|Đề bài|Câu hỏi|Đoạn văn(?: chung)?|Nội dung(?: đoạn văn)?|Bài đọc)\s*:\s*/giu)]
  if (sections.length) {
    result.body=body.slice(0,sections[0].index).trim()
    for (const [i,m] of sections.entries()) {
      let chunk=body.slice(m.index+m[0].length,sections[i+1]?.index??body.length).trim()
      const label=m[1].toLowerCase()
      let key=label==='yêu cầu'?'instruction':/^(?:đoạn văn|nội dung|bài đọc)/u.test(label)?'passage':'content'
      // Old exports append the passage after a translated "Yêu cầu" and
      // a blank line, without a passage heading.
      if (key==='instruction') {
        const pieces=chunk.split(/\n[ \t]*\n+/)
        chunk=pieces.shift().trim()
        if (pieces.length) result.body=[result.body,pieces.join('\n\n').trim()].filter(Boolean).join('\n\n')
      }
      if (result[key]) return null
      result[key]=chunk
    }
  } else result.body=body
  return result
}

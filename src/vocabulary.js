import source from './data/vocabulary.csv?raw'

const columns = ['id', 'word', 'meaning', 'pos', 'level', 'topic', 'example', 'translation']

export function parseVocabulary(csv) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (!quoted && (char === ',' || char === '\n')) {
      row.push(cell.trim())
      cell = ''
      if (char === '\n') {
        if (row.some(Boolean)) rows.push(row)
        row = []
      }
    } else {
      cell += char
    }
  }
  if (quoted) throw new Error('Unclosed CSV quote')
  if (row.length || cell) rows.push([...row, cell.trim()])

  const header = rows.shift()
  const indexes = columns.map((column) => header?.indexOf(column) ?? -1)
  if (indexes.includes(-1)) throw new Error('Missing vocabulary columns')

  const ids = new Set()
  return rows.map((fields) => {
    const entry = Object.fromEntries(columns.map((column, index) => [column, fields[indexes[index]]]))
    if (columns.some((column) => !entry[column]) || !/^\d+$/.test(entry.id) || ids.has(entry.id) || !['I', 'II'].includes(entry.level)) {
      throw new Error(`Invalid vocabulary row: ${entry.id ?? ''}`)
    }
    ids.add(entry.id)
    return entry
  })
}

export function normalizeSearch(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').normalize('NFC').trim()
}

export function shuffle(items) {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

export function makeQuiz(entries, count, direction) {
  const prompt = direction === 'vi' ? 'meaning' : 'word'
  const answer = prompt === 'word' ? 'meaning' : 'word'
  const prompts = new Set()
  const questions = []
  for (const entry of shuffle(entries)) {
    const promptKey = entry[prompt].toLowerCase()
    if (prompts.has(promptKey)) continue
    // Exclude alternative translations of the same prompt and duplicate labels.
    const unique = new Map([[entry[answer].toLowerCase(), entry[answer]]])
    for (const option of shuffle(entries)) {
      if (option[prompt].toLowerCase() !== promptKey) unique.set(option[answer].toLowerCase(), option[answer])
    }
    if (unique.size < 4) continue
    const distractors = [...unique.entries()].filter(([key]) => key !== entry[answer].toLowerCase()).map(([, value]) => value)
    prompts.add(promptKey)
    questions.push({ entry, prompt: entry[prompt], correct: entry[answer], options: shuffle([entry[answer], ...distractors.slice(0, 3)]) })
    if (questions.length === count) break
  }
  return questions
}

export const vocabulary = parseVocabulary(source)

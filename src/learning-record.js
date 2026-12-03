const storageKey = 'tienghan.learning.v1'
const knownStatuses = new Set(['studied', 'mastered', 'review'])
const validDate = (value) => Number.isFinite(value) && Math.abs(value) <= 8.64e15
const emptyRecord = () => ({ words: {}, quizzes: [], activity: [] })

export function openLearningRecord(getStorage, entries) {
  const ids = new Set(entries.map(({ id }) => id))
  let storage
  let available = true
  let data = emptyRecord()

  try {
    storage = getStorage()
    const raw = storage.getItem(storageKey)
    if (raw) {
      const saved = JSON.parse(raw)
      data.words = Object.fromEntries(Object.entries(saved?.words ?? {}).filter(([id, status]) =>
        ids.has(id) && knownStatuses.has(status)))
      data.quizzes = Array.isArray(saved?.quizzes) ? saved.quizzes.filter((item) =>
        item && validDate(item.at) && Number.isInteger(item.total) && item.total > 0 &&
        Number.isInteger(item.score) && item.score >= 0 && item.score <= item.total) : []
      data.activity = Array.isArray(saved?.activity) ? saved.activity.filter((item) =>
        item && ids.has(item.id) && knownStatuses.has(item.status) && validDate(item.at)) : []
    }
  } catch {
    available = Boolean(storage)
  }

  function persist() {
    try {
      storage.setItem(storageKey, JSON.stringify(data))
      available = true
    } catch {
      available = false
    }
  }

  return {
    get data() { return data },
    get available() { return available },
    mark(id, status) {
      if (!ids.has(id) || !knownStatuses.has(status)) return
      if (data.words[id] === status || (status === 'studied' && data.words[id])) return
      data.words[id] = status
      data.activity.unshift({ id, status, at: Date.now() })
      persist()
    },
    finishQuiz(answers) {
      let score = 0
      for (const { question, selected } of answers) {
        const { id } = question.entry
        const correct = selected === question.correct
        if (correct) score += 1
        const status = correct ? 'studied' : 'review'
        if (data.words[id] === status || (correct && data.words[id])) continue
        data.words[id] = status
        data.activity.unshift({ id, status, at: Date.now() })
      }
      data.quizzes.unshift({ score, total: answers.length, at: Date.now() })
      persist()
      return score
    },
    summary() {
      const statuses = Object.values(data.words)
      return {
        total: entries.length,
        studied: statuses.length,
        mastered: statuses.filter((status) => status === 'mastered').length,
        review: statuses.filter((status) => status === 'review').length,
        percent: entries.length ? Math.round(statuses.length / entries.length * 100) : 0,
      }
    },
  }
}

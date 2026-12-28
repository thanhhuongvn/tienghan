import {ensureExamMember,getExamSession} from './exam-api.js'
import {memberStorage,memberAccount} from './member-state.js'
import '@fontsource-variable/noto-sans-kr'
import './style.css'
import './vocabulary-engine/library.css'
import './huongiu-ui.css'
import { mountLibrary, renderLegacyTopics, renderLegacyRoom } from './vocabulary-engine/library.js'
import { makeQuiz, normalizeSearch, shuffle, vocabulary } from './vocabulary.js'
import reading from './data/topik-reading.json'
import { openLearningRecord } from './learning-record.js'

const byId = (id) => document.getElementById(id)
const all = (selector) => [...document.querySelectorAll(selector)]
const sessionSize = 25
const collections = new Map(reading.map((book) => [`vocabulary/${book.id}`, book]))
const topicRoutes = new Map()
for (const [path, book] of collections) {
  for (const topic of book.topics) {
    topicRoutes.set(`${path}/${topic.id}`, {
      path, topic,
      words: topic.items.map((item, index) => ({
        id: item.id, number: index + 1, word: item.ko, meaning: item.vi,
        example: item.example_ko || '', translation: item.example_vi || '',
        source: item.source, alternatives: item.meanings, pos: 'entry', level: 'II', topic: topic.id,
      })),
    })
  }
}
const allWords = [...vocabulary, ...[...topicRoutes.values()].flatMap(({ words }) => words)]
let account=null, currentRecord
function getRecord(){const next=memberAccount();if(!currentRecord||next!==account){account=next;currentRecord=openLearningRecord(()=>memberStorage(),allWords)}return currentRecord}
const record={get data(){return getRecord().data},get available(){return getRecord().available},mark(...a){return getRecord().mark(...a)},finishQuiz(...a){return getRecord().finishQuiz(...a)},summary(){return getRecord().summary()}}
const entries = new Map(allWords.map((entry) => [entry.id, entry]))
let studyWords = vocabulary
let selectedTopic = null
const dictionary = {
  noun: ['명사', 'Danh từ'], verb: ['동사', 'Động từ'], adjective: ['형용사', 'Tính từ'], adverb: ['부사', 'Trạng từ'],
  entry: ['단어·표현', 'Từ và cụm từ'], traffic: ['교통', 'Giao thông'],
  nature: ['자연', 'Thiên nhiên'], daily: ['일상', 'Đời sống'], study: ['학습', 'Học tập'],
  travel: ['여행', 'Du lịch'], culture: ['문화', 'Văn hóa'], food: ['음식', 'Ẩm thực'],
  studied: ['학습', 'Đã học'], mastered: ['암기 완료', 'Đã thuộc'], review: ['복습 필요', 'Cần ôn'],
}

let language = 'ko'
const local = (ko, vi) => language === 'vi' ? vi : ko
const term = (key) => {
  if (dictionary[key]) return local(...dictionary[key])
  const topic = selectedTopic?.topic
  return topic?.id === key ? local(topic.name_ko, topic.name) : key
}
const text = (id, value) => { byId(id).textContent = value }

function node(tag, value, lang) {
  const element = document.createElement(tag)
  element.textContent = value
  if (lang) element.lang = lang
  return element
}

// Keep the original Korean text available before JavaScript and between language changes.
const languageButtons = all('[data-language]')
const translationAttributes = { label: 'aria-label', alt: 'alt', content: 'content', placeholder: 'placeholder' }
const translations = all('[data-vi], [data-vi-label], [data-vi-alt], [data-vi-content], [data-vi-placeholder]').map((element) => {
  const key = Object.keys(translationAttributes).find((key) => element.hasAttribute(`data-vi-${key}`))
  const attribute = translationAttributes[key]
  return { element, attribute, ko: attribute ? element.getAttribute(attribute) : element.textContent, vi: element.getAttribute(key ? `data-vi-${key}` : 'data-vi') }
})
const koreanTitle = document.title

for (const button of languageButtons) {
  button.addEventListener('click', () => {
    language = button.dataset.language
    document.documentElement.lang = language
    document.title = local(koreanTitle, 'Góc học tiếng Hàn | Từ vựng và TOPIK')
    for (const { element, attribute, ...values } of translations) {
      if (attribute) element.setAttribute(attribute, values[language])
      else element.textContent = values[language]
    }
    for (const option of languageButtons) option.setAttribute('aria-pressed', String(option.dataset.language === language))
    renderCatalog()
    renderFilterOptions()
    renderWords()
    renderCard()
    renderQuiz()
    renderProgress()
    renderSpeechMessages()
  })
}
document.querySelector('.language-control').hidden = false

const pages = all('[data-page]')
const modes = all('[data-mode]')
const menu = byId('main-menu')
const menuButton = byId('menu-toggle')
const menuLinks = [...menu.querySelectorAll('a')]
const studyLinks = all('.study-tabs a')
const aboutSections = new Set(['about', 'about-page', 'interests', 'projects', 'vision', 'contact'])
const topikSections = new Set(['topik', ...all('.module-row').map(({ id }) => id)])
const studyModes = new Set(modes.map(({ id }) => id))
const smallMenu = window.matchMedia('(max-width: 60rem)')
let menuOpen = false
let page = 'home'
let lastMode = null

function renderMenu() {
  menuButton.hidden = !smallMenu.matches
  menu.hidden = smallMenu.matches && !menuOpen
  menuButton.setAttribute('aria-expanded', String(smallMenu.matches && menuOpen))
}

function catalogLink(path, title) {
  const link = node('a', title)
  link.className = 'button button-secondary'
  link.href = '#' + path
  return link
}

function bookTitle(book) {
  return local(book.name_ko || 'TOPIK II 읽기 기출 12회분 어휘', book.name)
}

const legacyBook = [...collections][0]
const renderV2 = mountLibrary({root: byId('v2-library-root'), legacy: {path:legacyBook[0],ko:legacyBook[1].name_ko || 'TOPIK II 읽기 기출 12회 어휘',vi:'Từ vựng qua 12 bộ đề Đọc TOPIK II'},language:()=>language})
function renderCatalog() {
  const route = location.hash.slice(1)
  byId('vocab-library').classList.toggle('hu-vocab-inner',route!=='vocabulary')
  if (route === 'vocabulary' || route.startsWith('vocabulary/new/')) renderV2(route)
  byId('vocab-book-links').replaceChildren(...[...collections].map(([path, book]) => catalogLink(path, bookTitle(book))))
  const path = location.hash.slice(1)
  const book = collections.get(path)
  if (book) {
    text('vocab-book-title', bookTitle(book))
    renderLegacyTopics(byId('vocab-topics'),path,book)
  }
  if (selectedTopic) {
    const topicPath=path.split('/').slice(0,3).join('/')
    renderLegacyRoom(byId('v2-library-root'),{path:topicPath,book:collections.get(selectedTopic.path),topic:selectedTopic.topic,words:selectedTopic.words,record,language:()=>language,target:path})
  }
}

function resetBatchOptions() {
  const size = studyWords.length
  const options = Array.from({length: Math.ceil(size / sessionSize)}, (_, index) => {
    const start = index * sessionSize
    const option = node('option', `${start + 1}–${Math.min(start + sessionSize, size)}`)
    option.value = index
    return option
  })
  byId('card-batch').replaceChildren(...options)
}

function selectView(scroll = false) {
  const target = location.hash.slice(1)
  if (target === 'main-content' || target === 'top') return
  const topicPath = target.split('/').slice(0, 3).join('/')
  const selection = topicRoutes.get(topicPath) ?? null
  const inTopic = Boolean(selection)
  const modeId = inTopic ? 'vocab-library'
    : (target === 'vocabulary' || target.startsWith('vocabulary/new/')) ? 'vocab-library'
      : collections.has(target) ? 'vocab-topics' : target
  const next = studyModes.has(modeId) ? 'study'
    : aboutSections.has(target) ? 'about'
      : topikSections.has(target) ? 'topik'
        : target === 'progress' ? 'progress' : 'home'
  const mode = next === 'study' ? modeId : null
  const learning = mode && !['vocab-library', 'vocab-topics'].includes(mode)
  byId('sample-vocab-note').hidden = !learning || inTopic
  byId('vocab-topic-heading').hidden = true
  document.querySelector('.study-tabs').hidden = !learning
  byId('card-batch-control').hidden = !inTopic || !learning
  studyLinks.forEach((link, i) => {
    link.hash = inTopic ? '#' + topicPath + ['', '/flashcards', '/quiz'][i] : ['#word-list-view', '#flashcards', '#quiz'][i]
  })
  quizResults.querySelector('a').hash = inTopic ? '#' + topicPath + '/flashcards' : '#flashcards'
  byId('quiz-size').disabled = inTopic
  if (inTopic) byId('quiz-size').value = String(sessionSize)
  if (selection !== selectedTopic) {
    selectedTopic = selection
    studyWords = selection?.words ?? vocabulary
    cardOrder = studyWords.map(({ id }) => id)
    cardIndex = 0
    flipped = false
    cardMessage = null
    quiz = null
    unavailableSize = false
    resetBatchOptions()
    reviewOnly.checked = false
    search.value = level.value = part.value = topic.value = ''
    renderFilterOptions()
    renderWords()
    renderQuiz()
  }

  renderCatalog()
  for (const panel of pages) panel.hidden = panel.dataset.page !== next
  for (const panel of modes) panel.hidden = panel.dataset.mode !== mode
  const active = next === 'study' ? 'vocabulary' : next === 'topik' ? target : next
  for (const link of [...menuLinks, ...studyLinks]) {
    const current = studyLinks.includes(link) ? link.hash === '#' + target : link.hash === '#' + active
    if (current) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }

  if (next === 'progress') renderProgress()
  if (mode === 'flashcards') renderCard()
  if (scroll) {
    const focusWasInMenu = smallMenu.matches && menu.contains(document.activeElement)
    if ((next === 'topik' && target !== 'topik') || (next === 'about' && target !== 'about' && target !== 'about-page')) {
      byId(target)?.scrollIntoView()
    } else if (page !== next || lastMode !== mode || target === 'home' || inTopic || target.startsWith('vocabulary/new/')) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (page !== next || lastMode !== mode || focusWasInMenu) byId('main-content').focus({ preventScroll: true })
  }
  page = next
  lastMode = mode
  menuOpen = false
  renderMenu()
}

menuButton.addEventListener('click', () => {
  menuOpen = !menuOpen
  renderMenu()
})
menu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && smallMenu.matches) {
    menuOpen = false
    renderMenu()
    menuButton.focus()
  }
})
menu.addEventListener('click', (event) => {
  if (event.target.closest('a')?.hash === location.hash && smallMenu.matches) {
    menuOpen = false
    renderMenu()
    menuButton.focus()
  }
})
smallMenu.addEventListener('change', () => {
  menuOpen = false
  renderMenu()
})

const search = byId('word-search')
const level = byId('word-level')
const part = byId('word-pos')
const topic = byId('word-topic')
const wordList = byId('word-list')

function renderFilterOptions() {
  for (const [select, field] of [[part, 'pos'], [topic, 'topic']]) {
    const selected = select.value
    const options = [...new Set(studyWords.map((entry) => entry[field]))].map((value) => {
      const option = node('option', term(value))
      option.value = value
      return option
    })
    select.replaceChildren(select.options[0], ...options)
    select.value = selected
  }
}

function renderWords() {
  const query = normalizeSearch(search.value)
  const words = studyWords.filter((entry) =>
    (!level.value || entry.level === level.value) &&
    (!part.value || entry.pos === part.value) &&
    (!topic.value || entry.topic === topic.value) &&
    [entry.word, entry.meaning].some((word) => normalizeSearch(word).includes(query)))
  text('word-count', local(`${words.length}개 단어`, `${words.length} từ`))
  wordList.replaceChildren()
  if (!words.length) {
    wordList.append(node('p', local('조건에 맞는 단어가 없습니다.', 'Không có từ phù hợp.')))
    return
  }
  for (const entry of words) {
    const item = node('article', '')
    item.className = 'word-row'
    const heading = node('div', '')
    const number = node('span', entry.number ?? entry.id)
    number.className = 'word-number'
    heading.append(number, node('h3', entry.word, 'ko'), node('p', entry.meaning, 'vi'))
    const details = node('div', '')
    const tags = node('p', `TOPIK ${entry.level} / ${term(entry.pos)} / ${term(entry.topic)}`)
    tags.className = 'word-tags'
    details.append(tags)
    if (entry.example) details.append(node('p', entry.example, 'ko'), node('p', entry.translation, 'vi'))
    if (!entry.example && entry.alternatives && entry.alternatives !== entry.meaning) details.append(node('p', entry.alternatives, 'vi'))
    if (entry.source) {
      const listen = node('button', local('발음 듣기', 'Nghe cụm từ'))
      listen.type = 'button'
      listen.className = 'button button-secondary sound-button'
      const message = node('p', '')
      message.className = 'speech-message'
      message.setAttribute('aria-live', 'polite')
      listen.addEventListener('click', () => speak(entry.word, listen))
      details.append(node('small', local('출처: ', 'Nguồn: ') + entry.source), listen, message)
    }
    item.append(heading, details)
    wordList.append(item)
  }
}

search.addEventListener('input', renderWords)
for (const filter of [level, part, topic]) filter.addEventListener('change', renderWords)

const today = new Date()
const day = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000)
const daily = vocabulary.length ? vocabulary[day % vocabulary.length] : null
if (daily) {
  text('daily-word', daily.word)
  text('daily-meaning', daily.meaning)
  text('daily-example', daily.example)
  byId('daily-speak').hidden = false
  byId('daily-speak').addEventListener('click', (event) => speak(daily.word, event.currentTarget))
}

const speechMessages = new Map()
let speechRequest = 0

function renderSpeechMessages() {
  for (const [element, key] of speechMessages) {
    element.textContent = key === 'unsupported'
      ? local('이 브라우저에서 한국어 음성을 재생할 수 없습니다.', 'Trình duyệt này không phát được giọng đọc tiếng Hàn.')
      : key === 'waiting'
        ? local('한국어 음성을 확인하고 있습니다.', 'Đang tìm giọng đọc tiếng Hàn.')
        : ''
  }
}

async function speak(word, button) {
  const message = button.closest('.daily-word, .flash-workspace, .word-row').querySelector('.speech-message')
  const request = ++speechRequest
  const setMessage = (key) => {
    if (request !== speechRequest) return
    speechMessages.set(message, key)
    renderSpeechMessages()
  }
  for (const [element, key] of speechMessages) {
    if (key !== 'waiting' && element.isConnected) continue
    speechMessages.delete(element)
    element.textContent = ''
  }
  const synth = window.speechSynthesis
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
    setMessage('unsupported')
    return
  }
  try {
    synth.cancel()
    if (!synth.getVoices().length) {
      setMessage('waiting')
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer)
          synth.removeEventListener('voiceschanged', done)
          resolve()
        }
        const timer = setTimeout(done, 700)
        synth.addEventListener('voiceschanged', done, { once: true })
      })
    }
    if (request !== speechRequest) return
    const korean = synth.getVoices().filter(({ lang }) => /^ko(?:[-_]|$)/i.test(lang))
    const female = [/SunHi/i, /JiMin/i, /SeoHyeon/i, /Yuna|유나/i, /Heami|해미/i]
    const voice = female.map((name) => korean.find(({ name: label }) => name.test(label))).find(Boolean)
      || (!selectedTopic ? korean[0] : undefined)
    if (!voice) {
      setMessage('unsupported')
      return
    }
    const utterance = new SpeechSynthesisUtterance(word)
    utterance.lang = 'ko-KR'
    utterance.voice = voice
    utterance.onerror = () => { if (request === speechRequest) setMessage('unsupported') }
    setMessage('')
    synth.speak(utterance)
  } catch {
    setMessage('unsupported')
  }
}

const reviewOnly = byId('review-only')
const flip = byId('flip-card')
const front = flip.querySelector('.flash-front')
const back = flip.querySelector('.flash-back')
const shuffleCards = byId('shuffle-cards')
let cardOrder = vocabulary.map(({ id }) => id)
let cardIndex = 0
let flipped = false
let cardMessage = null
let flashEntry = null

function activeCards() {
  const cards = reviewOnly.checked ? cardOrder.filter((id) => record.data.words[id] === 'review') : cardOrder
  if (!selectedTopic) return cards
  const start = reviewOnly.checked ? 0 : Number(byId('card-batch').value) * sessionSize
  return cards.slice(start, start + sessionSize)
}

// V2.2.2 Legacy Navigation
const legacyPrev = byId('previous-card')
const legacyNext = byId('next-card')

const legacyNavigation = node('div', '')
legacyNavigation.className = 'v222-navigation'

flip.before(legacyNavigation)
legacyNavigation.append(legacyPrev, flip, legacyNext)

legacyPrev.classList.add('v222-arrow')
legacyNext.classList.add('v222-arrow')

const legacyNumber = node('p', '')
legacyNumber.className = 'v222-number'
legacyNavigation.before(legacyNumber)

const legacyHint = node('p', '')
legacyHint.className = 'v222-keyboard-hint'
legacyNavigation.after(legacyHint)

legacyNavigation.tabIndex = 0

function updateLegacyNavigation() {
  legacyPrev.textContent = '❮'
  legacyNext.textContent = '❯'

  legacyPrev.setAttribute('aria-label',
    local('이전 카드','Thẻ trước'))
  legacyNext.setAttribute('aria-label',
    local('다음 카드','Thẻ tiếp theo'))

  legacyPrev.title = local('이전 카드','Thẻ trước')
  legacyNext.title = local('다음 카드','Thẻ tiếp theo')

  legacyNumber.textContent = flashEntry
    ? 'No. ' + (flashEntry.number ??
        studyWords.findIndex(x=>x.id===flashEntry.id)+1)
    : ''

  legacyHint.textContent = local(
    '← → 이동 · Space 뒤집기',
    '← → Chuyển thẻ · Space lật thẻ'
  )
}

legacyNavigation.addEventListener('keydown', e=>{
  if(!flashEntry || e.altKey || e.ctrlKey ||
     e.metaKey || e.shiftKey)return

  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    const button = e.key==='ArrowLeft'
      ? legacyPrev : legacyNext
    if(!button.disabled)button.click()
  }else if(e.code==='Space' &&
           e.target===legacyNavigation){
    e.preventDefault()
    flip.click()
  }
})

let legacyTouchX=0
let legacyTouchY=0
let legacyTouchActive=false

flip.addEventListener('touchstart',e=>{
  legacyTouchActive=e.touches.length===1
  legacyTouchX=e.changedTouches[0].clientX
  legacyTouchY=e.changedTouches[0].clientY
},{passive:true})

flip.addEventListener('touchcancel',()=>{
  legacyTouchActive=false
},{passive:true})

flip.addEventListener('touchend',e=>{
  if(!legacyTouchActive)return
  legacyTouchActive=false

  const dx=e.changedTouches[0].clientX-legacyTouchX
  const dy=e.changedTouches[0].clientY-legacyTouchY

  if(Math.abs(dx)>55 &&
     Math.abs(dx)>Math.abs(dy)*1.5){
    if(e.cancelable)e.preventDefault()
    const button=dx<0?legacyNext:legacyPrev
    if(!button.disabled)button.click()
  }
},{passive:false})

function renderCard() {
  const cards = activeCards()
  cardIndex = Math.min(cardIndex, Math.max(0, cards.length - 1))
  flashEntry = entries.get(cards[cardIndex])
  byId('flash-content').hidden = !flashEntry
  byId('flash-empty').hidden = Boolean(flashEntry)
  shuffleCards.disabled = cards.length < 2
  const percent = Math.round(studyWords.filter(({ id }) => record.data.words[id]).length / studyWords.length * 100)
  byId('flash-progress').value = percent
  text('flash-progress-text', `${percent}%`)
  text('flash-feedback', cardMessage ? `${cardMessage.word}: ${term(cardMessage.status)}` : '')
  updateLegacyNavigation()
  if (!flashEntry) return
  text('card-position', `${cardIndex + 1} / ${cards.length}`)
  text('flash-word', flashEntry.word)
  text('flash-meaning', flashEntry.meaning)
  text('flash-example', flashEntry.example)
  text('flash-source', flashEntry.source || '')
  byId('flash-example-speak').hidden = !flashEntry.example
  text('flash-translation', flashEntry.translation)
  flip.setAttribute('aria-pressed', String(flipped))
  front.setAttribute('aria-hidden', String(flipped))
  back.setAttribute('aria-hidden', String(!flipped))
  byId('previous-card').disabled = cardIndex === 0
  byId('next-card').disabled = cardIndex === cards.length - 1
}

function moveCard(index) {
  cardIndex = index
  flipped = false
  cardMessage = null
  renderCard()
}

flip.addEventListener('click', () => {
  flipped = !flipped
  if (flipped) record.mark(flashEntry.id, 'studied')
  renderCard()
})
byId('previous-card').addEventListener('click', () => moveCard(cardIndex - 1))
byId('next-card').addEventListener('click', () => moveCard(cardIndex + 1))
byId('card-batch').addEventListener('change', () => moveCard(0))
reviewOnly.addEventListener('change', () => moveCard(0))
shuffleCards.addEventListener('click', () => {
  if (selectedTopic && !reviewOnly.checked) {
    const offset = Number(byId('card-batch').value) * sessionSize
    cardOrder.splice(offset, sessionSize, ...shuffle(cardOrder.slice(offset, offset + sessionSize)))
  } else cardOrder = shuffle(cardOrder)
  moveCard(0)
})
byId('flash-example-speak').addEventListener('click', (event) => speak(flashEntry.example, event.currentTarget))
byId('flash-speak').addEventListener('click', (event) => speak(flashEntry.word, event.currentTarget))
for (const [id, status] of [['mark-mastered', 'mastered'], ['mark-review', 'review']]) {
  byId(id).addEventListener('click', () => {
    cardMessage = { word: flashEntry.word, status }
    record.mark(flashEntry.id, status)
    if (reviewOnly.checked && status === 'mastered') flipped = false
    renderCard()
    if (!flashEntry) reviewOnly.focus()
  })
}

const quizSetup = byId('quiz-setup')
const quizPlay = byId('quiz-play')
const quizResults = byId('quiz-results')
const quizNext = byId('quiz-next')
const quizOptions = byId('quiz-options')
let quiz = null
let unavailableSize = false

function renderQuiz() {
  quizSetup.hidden = Boolean(quiz)
  quizPlay.hidden = !quiz || quiz.finished
  quizResults.hidden = !quiz?.finished
  text('quiz-setup-message', unavailableSize ? local('이 문제 수를 만들 수 있는 어휘가 부족합니다.', 'Chưa đủ từ để tạo số câu hỏi này.') : '')
  if (!quiz) return
  if (quiz.finished) {
    text('quiz-score', local(`${quiz.score} / ${quiz.questions.length} 정답`, `${quiz.score} / ${quiz.questions.length} câu đúng`))
    const mistakes = quiz.answers.filter(({ question, selected }) => question.correct !== selected)
    byId('quiz-perfect').hidden = mistakes.length > 0
    byId('quiz-mistakes').replaceChildren(...mistakes.map(({ question, selected }) => {
      const item = node('li', '')
      item.append(node('strong', question.entry.word, 'ko'), node('span', question.entry.meaning, 'vi'),
        node('p', local(`선택한 답: ${selected}`, `Bạn chọn: ${selected}`)))
      return item
    }))
    return
  }
  const question = quiz.questions[quiz.index]
  const answer = quiz.answers[quiz.index]
  const choices = question.options.map((choice, index) => {
    const button = node('button', '', quiz.direction === 'ko' ? 'vi' : 'ko')
    button.type = 'button'
    button.className = 'quiz-option'
    const marker = node('span', String.fromCharCode(65 + index))
    marker.className = 'choice-marker'
    marker.setAttribute('aria-hidden', 'true')
    button.append(marker, node('span', choice))
    button.disabled = Boolean(answer)
    if (answer && choice === question.correct) button.classList.add('correct')
    if (answer?.selected === choice && choice !== question.correct) button.classList.add('incorrect')
    button.addEventListener('click', () => {
      if (quiz.answers[quiz.index]) return
      quiz.answers[quiz.index] = { question, selected: choice }
      renderQuiz()
      quizNext.focus()
    })
    return button
  })
  const prompt = byId('quiz-prompt')
  prompt.textContent = question.prompt
  prompt.lang = quiz.direction
  text('quiz-position', `${quiz.index + 1} / ${quiz.questions.length}`)
  quizOptions.replaceChildren(...choices)
  text('quiz-feedback', !answer ? '' : answer.selected === question.correct
    ? local('정답입니다.', 'Chính xác.')
    : local(`오답입니다. 정답: ${question.correct}`, `Chưa đúng. Đáp án: ${question.correct}`))
  const isLast = quiz.index === quiz.questions.length - 1
  quizNext.textContent = isLast ? local('결과 보기', 'Xem kết quả') : local('다음', 'Tiếp theo')
  quizNext.disabled = !answer
}

quizSetup.addEventListener('submit', (event) => {
  event.preventDefault()
  const direction = byId('quiz-direction').value
  const size = Number(byId('quiz-size').value)
  const questions = makeQuiz(studyWords, selectedTopic ? Math.min(size, studyWords.length) : size, direction)
  unavailableSize = selectedTopic ? questions.length === 0 : questions.length !== size
  if (!unavailableSize) quiz = { direction, questions, index: 0, answers: [], score: 0, finished: false }
  renderQuiz()
  if (quiz) byId('quiz-prompt').focus()
})
quizNext.addEventListener('click', () => {
  if (!quiz?.answers[quiz.index] || quiz.finished) return
  if (quiz.index === quiz.questions.length - 1) {
    quiz.score = record.finishQuiz(quiz.answers)
    quiz.finished = true
    renderQuiz()
    byId('quiz-score').focus()
  } else {
    quiz.index += 1
    renderQuiz()
    byId('quiz-prompt').focus()
  }
})
byId('quiz-reset').addEventListener('click', () => {
  quiz = null
  renderQuiz()
  byId('quiz-direction').focus()
})
quizResults.querySelector('a').addEventListener('click', () => {
  reviewOnly.checked = true
  moveCard(0)
})

function renderProgress() {
  const summary = record.summary()
  for (const key of ['total', 'studied', 'mastered', 'review']) text(`stat-${key}`, summary[key])
  text('progress-text', `${summary.percent}%`)
  byId('learning-progress').value = summary.percent
  text('storage-status', record.available ? '' : local('브라우저 저장소를 사용할 수 없어 새로고침 후 기록이 사라질 수 있습니다.', 'Không thể lưu trên trình duyệt; lịch sử có thể mất khi tải lại.'))
  const format = new Intl.DateTimeFormat(local('ko-KR', 'vi-VN'), { dateStyle: 'medium', timeStyle: 'short' })
  function dated(value, at) {
    const item = node('li', '')
    const date = new Date(at)
    const time = node('time', format.format(date))
    time.dateTime = date.toISOString()
    item.append(node('span', value), time)
    return item
  }
  const scores = record.data.quizzes.map(({ score, total, at }) => dated(`${score} / ${total}`, at))
  const activity = record.data.activity.map(({ id, status, at }) => dated(`${entries.get(id).word} — ${term(status)}`, at))
  byId('score-history').replaceChildren(...(scores.length ? scores : [node('li', local('아직 퀴즈 점수가 없습니다.', 'Chưa có điểm kiểm tra.'))]))
  byId('activity-history').replaceChildren(...(activity.length ? activity : [node('li', local('아직 학습 기록이 없습니다.', 'Chưa có lịch sử học tập.'))]))
}

async function initMemberHome(){
 if(getExamSession())try{await ensureExamMember()}catch(e){console.warn('Member progress unavailable',e.message)}
 renderFilterOptions();renderWords();renderCard();renderQuiz();renderProgress();selectView();renderMenu()
 window.addEventListener('hashchange', () => selectView(true))
}
initMemberHome()

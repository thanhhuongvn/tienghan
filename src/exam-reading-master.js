// HUONGIU Reading Master V1 — rendered only from the authorized, submitted review response.
const SCHEMA = 'huongiu.reading.review.v1'
const STYLES = new Set(['green','blue','red_strike','orange'])
const el = (tag, text = '', cls = '') => {
  const node = document.createElement(tag)
  node.textContent = text ?? ''
  if (cls) node.className = cls
  return node
}
const str = v => typeof v === 'string' ? v : ''
const number = n => ['①','②','③','④'][n-1] || String(n)
export function readMasterReview(value, questionId) {
  let p = value
  if (typeof p === 'string') {
    if (!p.trimStart().startsWith('{')) return null
    try { p = JSON.parse(p) } catch { return null }
  }
  if (p?.schema !== SCHEMA || p.question_id !== questionId ||
      ![1,2,3,4].includes(p.correct_option) ||
      !Array.isArray(p.options) || p.options.length!==4 ||
      p.options.some((a,i)=>a?.option!==i+1 ||
        typeof a.translation_vi!=='string' || typeof a.analysis_vi!=='string') ||
      !Array.isArray(p.marks)) return null
  return p
}

// Build ranges only for unique, exact visible substrings. Source HTML is already
// sanitized by the application's existing rich-text helper. Never insert HTML
// from marks, translations or explanations. Preserve existing tables and <u>.
export function applyReviewMarks(node, key, marks) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const nodes = []
  let full = '', current
  while ((current = walker.nextNode())) {
    nodes.push({node:current,start:full.length,end:full.length+current.data.length})
    full += current.data
  }
  const ranges=[]
  for(const m of marks) {
    if(m?.field!==key || !STYLES.has(m.style) || typeof m.text!=='string' || !m.text) continue
    const start=full.indexOf(m.text),end=start+m.text.length
    if(start<0 || full.indexOf(m.text,start+1)>=0 || ranges.some(r=>start<r.end&&end>r.start))continue
    ranges.push({start,end,style:m.style})
  }
  if(!ranges.length)return
  ranges.sort((a,b)=>a.start-b.start)
  for(const item of nodes) {
    const {node:n,start,end}=item
    const parts=ranges.filter(r=>r.start<end&&r.end>start)
    if(!parts.length)continue
    const fragment=document.createDocumentFragment()
    let cursor=0
    for(const r of parts){
      const a=Math.max(0,r.start-start), b=Math.min(n.data.length,r.end-start)
      if(a>cursor)fragment.append(document.createTextNode(n.data.slice(cursor,a)))
      fragment.append(el('span',n.data.slice(a,b),'hu-rm-mark hu-rm-'+r.style))
      cursor=b
    }
    if(cursor<n.data.length)fragment.append(document.createTextNode(n.data.slice(cursor)))
    n.replaceWith(fragment)
  }
}
function markedText(value, field, p, cls='') {
  const node=el('div',str(value),cls)
  applyReviewMarks(node,field,p.marks)
  return node
}
function sourceBlock(root,label,ko,vi,field,p,rich) {
  if(!ko&&!vi)return
  const section=el('section','','hu-rm-source-section')
  if(label)section.append(el('h4',label))
  if(ko){
    const original=rich('div',ko,'hu-rm-ko')
    applyReviewMarks(original,field+'_ko',p.marks)
    section.append(original)
  }
  if(vi)section.append(markedText(vi,field+'_vi',p,'hu-rm-vi'))
  root.append(section)
}
function detail(title,items,mapper) {
  if(!Array.isArray(items)||!items.length)return null
  const d=el('details','','hu-rm-detail')
  d.append(el('summary',title+' ('+items.length+')'))
  const list=el('dl','','hu-rm-list')
  for(const item of items) {
    const [name,desc]=mapper(item||{})
    if(name||desc)list.append(el('dt',name),el('dd',desc))
  }
  d.append(list)
  return d
}
export function renderMasterReview({p,q,g,r,attemptId,rich,media}) {
  const root=el('div','','hu-rm')
  const toolbar=el('div','','hu-rm-toolbar')
  const grade=el('div','','hu-rm-grade')
  const key=el('strong','Đáp án '+number(p.correct_option),'hu-rm-key')
  grade.append(key,el('span',r.selected_option==null?'Bạn bỏ trống':'Bạn chọn '+number(Number(r.selected_option))))
  if(Number(r.correct_option)!==p.correct_option ||
     (r.selected_option!=null && typeof r.is_correct==='boolean' && r.is_correct!==(Number(r.selected_option)===p.correct_option))) {
    grade.append(el('small','Đáp án lời chữa đã được hiệu chỉnh. Điểm lần thi này vẫn theo kết quả đã lưu.','hu-rm-history-note'))
  }
  const toggle=el('button','Ẩn dịch Việt','hu-rm-toggle')
  toggle.type='button'
  toggle.setAttribute('aria-pressed','false')
  let hidden=false
  let dialog=null
  toggle.addEventListener('click',()=>{
    hidden=!hidden
    root.classList.toggle('hu-rm-hide-vi',hidden)
    dialog?.classList.toggle('hu-rm-hide-vi',hidden)
    toggle.textContent=hidden?'Hiện dịch Việt':'Ẩn dịch Việt'
    toggle.setAttribute('aria-pressed',String(hidden))
  })
  toolbar.append(grade,toggle)
  root.append(toolbar)
  const grid=el('div','','hu-rm-grid')
  function buildSource(host) {
    sourceBlock(host,'Yêu cầu chung',g?.instruction_ko,p.group_instruction_vi,'group_instruction',p,rich)
    sourceBlock(host,'Đoạn văn',g?.passage_ko,p.passage_vi,'passage',p,rich)
    if(g?.has_media){
      const visual=el('section','','hu-rm-source-section hu-rm-image')
      media(visual,attemptId,'group',g.group_id,true)
      if(p.group_media_translation_vi)visual.append(markedText(p.group_media_translation_vi,'group_media_translation_vi',p,'hu-rm-vi'))
      host.append(visual)
    }
    // Many single-question records repeat the group instruction. Do not duplicate the same text.
    if(!g || q.instruction_ko!==g.instruction_ko)sourceBlock(host,'Câu hỏi',q.instruction_ko,p.instruction_vi,'instruction',p,rich)
    sourceBlock(host,'',q.content_ko,p.content_vi,'content',p,rich)
    if(q.has_media){
      const visual=el('section','','hu-rm-source-section hu-rm-image')
      media(visual,attemptId,'question',q.question_id,true)
      if(p.media_translation_vi)visual.append(markedText(p.media_translation_vi,'media_translation_vi',p,'hu-rm-vi'))
      host.append(visual)
    }
  }
  const source=el('section','','hu-rm-source')
  source.append(el('h3','Đề bài · 해석'))
  buildSource(source)
  const right=el('section','','hu-rm-right')
  const rightHead=el('div','','hu-rm-right-head')
  const peek=el('button','Xem lại đề bài','hu-rm-peek')
  peek.type='button'
  peek.addEventListener('click',()=>{
    if(root.querySelector('dialog[open]'))return
    dialog=el('dialog','','hu-rm-sheet')
    dialog.setAttribute('aria-label','Đề bài và dịch nghĩa')
    dialog.classList.toggle('hu-rm-hide-vi',hidden)
    const bar=el('div','','hu-rm-sheet-header')
    const close=el('button','Đóng ×','hu-rm-toggle');close.type='button'
    close.addEventListener('click',()=>dialog.close())
    bar.append(el('h3','Đề bài · 해석'),close)
    const body=el('div','','hu-rm-sheet-body')
    buildSource(body);dialog.append(bar,body);root.append(dialog)
    dialog.addEventListener('close',()=>{dialog.remove();dialog=null;if(peek.isConnected)peek.focus()},{once:true})
    dialog.showModal()
  })
  rightHead.append(el('h3','Phương án · 선택지 분석'),peek)
  right.append(rightHead)
  for(let n=1;n<=4;n++){
    const option=p.options[n-1]
    const card=el('article','','hu-rm-option')
    if(n===p.correct_option)card.classList.add('is-correct')
    else if(n===Number(r.selected_option))card.classList.add('is-selected')
    const head=el('div','','hu-rm-option-head')
    head.append(el('span',number(n),'hu-rm-number'))
    if(n===p.correct_option)head.append(el('span','✓ Đáp án đúng','hu-rm-correct-label'))
    if(n===Number(r.selected_option))head.append(el('span','Bạn đã chọn','hu-rm-selected-label'))
    const ko=rich('div',q['option_'+n]||'','hu-rm-ko')
    applyReviewMarks(ko,'option_'+n+'_ko',p.marks)
    card.append(head,ko,markedText(option.translation_vi,'option_'+n+'_vi',p,'hu-rm-vi'))
    card.append(el('p',option.analysis_vi,'hu-rm-analysis'))
    if(option.trap_type)card.append(el('small','Bẫy: '+option.trap_type,'hu-rm-trap'))
    right.append(card)
  }
  if(p.reasoning_vi){
    const box=el('section','','hu-rm-reason')
    box.append(el('h3','Tư duy tìm đáp án'),el('p',p.reasoning_vi))
    right.append(box)
  }
  if(p.exam_tip){
    const box=el('section','','hu-rm-tip')
    box.append(el('h3','Mẹo làm bài'),el('p',p.exam_tip))
    right.append(box)
  }
  const vocabulary=detail('Từ vựng',p.vocabulary,x=>[str(x.ko),str(x.vi)])
  const grammar=detail('Ngữ pháp',p.grammar,x=>[str(x.pattern),str(x.explanation_vi)])
  if(vocabulary)right.append(vocabulary)
  if(grammar)right.append(grammar)
  grid.append(source,right);root.append(grid)
  return root
}

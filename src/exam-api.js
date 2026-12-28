import {registerDevice,openMemberState,resetMemberState,flushMemberState} from './member-state.js'
import './content-protection.js'
const SUPABASE_URL =
  (import.meta.env.DEV
    ? '/exam-backend'
    : 'https://kddglbxpgeggbisnyiok.supabase.co')

const SESSION_KEY = 'topik_exam_session_v1'

let memoryToken = null
let migrated = false
export function getExamSession() {
 try {
  let token=localStorage.getItem(SESSION_KEY)
  if(!migrated){migrated=true;const old=sessionStorage.getItem(SESSION_KEY);if(!token&&old){localStorage.setItem(SESSION_KEY,old);token=old}sessionStorage.removeItem(SESSION_KEY)}
  return token || memoryToken
 } catch {return memoryToken || sessionStorage.getItem(SESSION_KEY)}
}
export function setExamSession(token) {
 if(!/^[0-9a-f]{64}$/.test(token))throw Error('INVALID_SESSION')
 memoryToken=token
 localStorage.setItem(SESSION_KEY,token)
 sessionStorage.removeItem(SESSION_KEY)
 migrated=true
}
export function clearExamSession() {
 memoryToken=null;migrated=true;resetMemberState()
 try{localStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_KEY)}catch{}
}
let preparedToken=null,preparing=null
export async function ensureExamMember(){
 const token=getExamSession();if(!token)return null
 if(preparedToken===token)return
 if(preparing?.token===token)return preparing.promise
 const promise=(async()=>{try{await openMemberState(token);if(getExamSession()!==token)throw Error('INVALID_SESSION');preparedToken=token}catch(e){if(/INVALID_SESSION|DEVICE_LIMIT|DEVICE_MISMATCH/.test(e.message)&&getExamSession()===token)clearExamSession();throw e}})()
 preparing={token,promise}
 try{return await promise}finally{if(preparing?.promise===promise)preparing=null}
}
if(typeof window!=='undefined'){
 window.addEventListener('storage',e=>{if(e.key===SESSION_KEY){memoryToken=null;migrated=true;resetMemberState();window.location.reload()}})
 window.addEventListener('huongiu:member-logout',async()=>{if(!confirm('Đăng xuất mã hiện tại? Hãy lưu/nộp bài đang làm trước khi đăng xuất.'))return;try{await flushMemberState()}catch{if(!confirm('Có tiến độ chưa đồng bộ. Dữ liệu cục bộ còn giữ cho mã này. Vẫn đăng xuất?'))return}clearExamSession();location.reload()})
}
export class ExamAPIError extends Error {
  constructor(code, status, retryAfter = 0) {
    super(code)
    this.name = 'ExamAPIError'
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}

async function request(functionName, body) {
  const controller = new AbortController()

  const timeout = setTimeout(
    () => controller.abort(),
    30000
  )

  try {
    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/${functionName}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: import.meta.env.DEV ? 'same-origin' : 'omit',
        signal: controller.signal,
      }
    )

    let data

    try {
      data = await response.json()
    } catch {
      throw new ExamAPIError(
        'INVALID_SERVER_RESPONSE',
        response.status
      )
    }

    if (!response.ok || data.success === false) {
      throw new ExamAPIError(
        data.error || 'SERVICE_UNAVAILABLE',
        response.status,
        Number(
          data.retry_after ||
          response.headers.get('Retry-After') ||
          0
        )
      )
    }

    return data

  } catch (error) {
    if (error instanceof ExamAPIError) {
      throw error
    }

    throw new ExamAPIError(
      error.name === 'AbortError'
        ? 'REQUEST_TIMEOUT'
        : 'NETWORK_ERROR',
      0
    )

  } finally {
    clearTimeout(timeout)
  }
}

export async function activateExamCode(code) {
  const accessCode = String(code || '')
    .trim()
    .toUpperCase()

  if (!accessCode) {
    throw new ExamAPIError(
      'ACCESS_CODE_REQUIRED',
      400
    )
  }

  const data = await request('topik-auth', {
    action: 'activate',
    access_code: accessCode,
  })

  try{await flushMemberState()}catch{}
  const account = await registerDevice(data.session_token)
  resetMemberState()
  setExamSession(data.session_token)
  await openMemberState(data.session_token,account)
  preparedToken=data.session_token
  setTimeout(reportPresence,0)

  return data
}

export async function validateExamSession() {
  const token = getExamSession()

  if (!token) return false

  try {
    await ensureExamMember()
    const data = await request('topik-auth', {
      action: 'validate',
      session_token: token,
    })

    if (data.valid !== true) {
      clearExamSession()
      return false
    }

    return true

  } catch (error) {
    if (error.status === 401 || /INVALID_SESSION|DEVICE_LIMIT|DEVICE_MISMATCH/.test(error.message)) {
      clearExamSession()
      return false
    }

    throw error
  }
}

export async function examRequest(
  action,
  params = {}
) {
  const token = getExamSession()

  if (!token) {
    throw new ExamAPIError(
      'INVALID_SESSION',
      401
    )
  }

  try {
    await ensureExamMember()
    return await request('topik-exam', {
      ...params,
      action,
      session_token: token,
    })

  } catch (error) {
    if (
      error.status === 401 &&
      getExamSession() === token
    ) {
      clearExamSession()
    }

    throw error
  }
}

export const examAPI = {
  activate: activateExamCode,

  validate: validateExamSession,

  logout: clearExamSession,

  catalog: () =>
    examRequest('catalog'),

  listExams: (collectionId) =>
    examRequest('list_exams', {
      collection_id: collectionId,
    }),

  listTypes: () =>
    examRequest('list_types'),

  startExam: (examId) =>
    examRequest('start_exam', {
      exam_id: examId,
    }),

  startPractice: (typeId) =>
    examRequest('start_practice', {
      question_type_id: typeId,
    }),

  getAttempt: (attemptId) =>
    examRequest('get_attempt', {
      attempt_id: attemptId,
    }),

  saveResponses: (attemptId, responses) =>
    examRequest('save_responses', {
      attempt_id: attemptId,
      responses,
    }),

  submit: (attemptId) =>
    examRequest('submit_exam', {
      attempt_id: attemptId,
    }),

  review: (attemptId) =>
    examRequest('get_review', {
      attempt_id: attemptId,
    }),

  history: (limit = 20, offset = 0) =>
    examRequest('get_history', {
      limit,
      offset,
    }),

  progress: () =>
    examRequest('get_progress'),

  media: (attemptId, kind, mediaId) =>
    examRequest('get_media', {
      attempt_id: attemptId,
      media_kind: kind,
      media_id: mediaId,
    }),
}

// Non-blocking presence reporting. Browser ID is random, local to this browser;
// it is not a fingerprint. No access is denied from the observed count.
let lastPresenceKey='',lastPresenceAt=0
function trackingModule(){
 const p=location.pathname.toLowerCase()
 if(p.endsWith('/listening.html'))return 'Nghe'
 if(p.endsWith('/exam.html'))return 'Đọc'
 if(p.endsWith('/w52.html'))return 'Viết 52'
 if(p.endsWith('/w54.html'))return 'Viết 54'
 if(p.endsWith('/writing.html'))return 'Viết 51'
 if(p.endsWith('/hanja.html'))return 'Hanja'
 if(p==='/'||p.endsWith('/index.html')){
  const h=location.hash.toLowerCase()
  if(h.includes('vocab')||h.includes('library'))return 'Từ vựng'
  return 'Trang chủ'
 }
 return null
}
async function reportPresence(){
 if(typeof document==='undefined'||document.visibilityState!=='visible')return
 const token=getExamSession(),module=trackingModule()
 if(!token||!module)return
 const key=token+'|'+module,now=Date.now()
 if(lastPresenceKey===key&&now-lastPresenceAt<240000)return
 lastPresenceKey=key;lastPresenceAt=now
 let device=null
 try{
  device=localStorage.getItem('huongiu_device_v2')
  if(!/^[0-9a-f-]{36}$/i.test(device||'')){device=crypto.randomUUID();localStorage.setItem('huongiu_device_v2',device)}
 }catch{device=null}
 try{
  const {supabase}=await import('./supabase-client.js')
  if(getExamSession()!==token)return
  await ensureExamMember()
  await supabase.rpc('huongiu_record_activity_v2',{p_token:token,p_module:module,p_device:device})
 }catch{/* tracking is optional; never block study */}
}
if(typeof window!=='undefined'){
 setTimeout(reportPresence,1200)
 setInterval(reportPresence,300000)
 window.addEventListener('hashchange',()=>{void reportPresence()})
 document.addEventListener('visibilitychange',()=>{void reportPresence()})
}

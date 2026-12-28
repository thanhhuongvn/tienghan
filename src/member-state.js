import './member-state.css'
// Account-scoped progress. Server is authoritative for exam scores; only study-state is synced.
import {supabase} from './supabase-client.js'
const PREFIX='huongiu_sync_v3:'
const pageId=()=>crypto.randomUUID()
const parse=(s,d={})=>{try{return JSON.parse(s)||d}catch{return d}}
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const merge=(a,b)=>{for(const [k,v] of Object.entries(b||{}))a[k]={...obj(a[k]),...obj(v)};return a}
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x))
const currentToken=()=>{try{return localStorage.getItem('topik_exam_session_v1')||sessionStorage.getItem('topik_exam_session_v1')}catch{return null}}
let active=null,loading=null,loadingToken=null
function ui(s){
 if(typeof document==='undefined'||!document.body)return
 let bar=document.getElementById('huongiu-member-bar')
 if(!bar){bar=document.createElement('div');bar.id='huongiu-member-bar';bar.className='huongiu-member-bar';const info=document.createElement('span');info.setAttribute('role','status');info.id='huongiu-sync-state';const logout=document.createElement('button');logout.type='button';logout.textContent='Đăng xuất / Đổi mã';logout.onclick=()=>window.dispatchEvent(new Event('huongiu:member-logout'));bar.append(info,logout);document.body.append(bar)}
 bar.hidden=!s;if(s)bar.firstChild.textContent='Tiến độ: '+(pending(s).length?'đang chờ đồng bộ':s.synced?'đã kết nối đồng bộ':'lưu trên trình duyệt')
}
export function resetMemberState(){active=null;loading=null;loadingToken=null;ui(null)}
function device(){
 let id=localStorage.getItem('huongiu_device_v2')
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id||'')){id=pageId();localStorage.setItem('huongiu_device_v2',id)}
 return id
}
function label(){const ua=navigator.userAgent||'';return /iPad|Macintosh.*Mobile/i.test(ua)?'iPad':/iPhone/i.test(ua)?'iPhone':/Android/i.test(ua)?'Android':/Macintosh/i.test(ua)?'Mac':/Windows/i.test(ua)?'Windows':'Trình duyệt'}
export async function registerDevice(token){
 const {data,error}=await supabase.rpc('huongiu_bind_device_v3',{p_token:token,p_device:device(),p_label:label()})
 if(error)throw new Error(error.message)
 if(!data?.ok)throw new Error(data?.error||'INVALID_SESSION')
 return data.account_id
}
function pending(s){
 const all=[]
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i)
  if(key?.startsWith(s.base+'pending:')){const raw=localStorage.getItem(key),v=parse(raw);if(v.patch)all.push({key,raw,...v})}
 }
 return all.sort((a,b)=>(a.at||0)-(b.at||0))
}
function cache(s){try{localStorage.setItem(s.base+'cache',JSON.stringify(s.docs))}catch{}}
function dirty(s,patch){
 if(!Object.keys(patch).length)return
 const q=parse(localStorage.getItem(s.queue));q.patch=merge(obj(q.patch),patch);q.at=Date.now()
 localStorage.setItem(s.queue,JSON.stringify(q));merge(s.docs,patch);cache(s);ui(s)
 clearTimeout(s.timer);s.timer=setTimeout(()=>void sync(s,false).catch(()=>{}),6000)
}
async function sync(s,pull=false){
 if(s.token!==currentToken()||active!==s)return
 if(s.inflight){await s.inflight;if(s.token!==currentToken()||active!==s)return;if(pull)return sync(s,true);return}
 const task=(async()=>{
  const rows=pending(s),patch={};for(const q of rows)merge(patch,q.patch)
  if(!pull&&!rows.length)return
  // Break initial imports into modest requests; never clear a queue until all chunks succeed.
  const chunks=[];let batch={},size=0
  for(const [scope,entries] of Object.entries(patch))for(const [k,v] of Object.entries(entries)){
   const bytes=JSON.stringify([scope,k,v]).length*3
   if(size+bytes>240000&&size){chunks.push(batch);batch={};size=0}
   ;(batch[scope]??={})[k]=v;size+=bytes
  }
  if(size||!chunks.length)chunks.push(batch)
  let remote=null
  for(let i=0;i<chunks.length;i++){
   const doPull=pull&&i===chunks.length-1
   const {data,error}=await supabase.rpc('huongiu_sync_v3',{p_token:s.token,p_patch:chunks[i],p_pull:doPull})
   if(error||!data?.ok)throw new Error(error?.message||'SYNC_FAILED')
   if(doPull)remote=obj(data.state)
  }
  for(const q of rows)if(localStorage.getItem(q.key)===q.raw)localStorage.removeItem(q.key)
  if(remote){s.docs=remote;for(const q of pending(s))merge(s.docs,q.patch)}
  cache(s);s.synced=true;if(active===s)ui(s)
 })()
 s.inflight=task
 try{await task}finally{s.inflight=null}
}
export async function openMemberState(token,account){
 if(!token)return
 if(active?.token===token)return active
 if(loading&&loadingToken===token)return loading
 loadingToken=token
 const work=(async()=>{
  const own=account||await registerDevice(token)
  if(token!==currentToken())throw Error('INVALID_SESSION')
  const base=PREFIX+own+':'
  const s={token,own,base,queue:base+'pending:'+pageId(),docs:parse(localStorage.getItem(base+'cache')),synced:false,inflight:null}
  for(const q of pending(s))merge(s.docs,q.patch)
  active=s
  // Pull before mounting the learning room. Do not silently load another student's guest data.
  try{await sync(s,true)}catch(e){if(!Object.keys(s.docs).length){active=null;throw e}}
  if(active!==s||token!==currentToken())throw Error('INVALID_SESSION')
  if(s.synced)await importOld(s)
  ui(s);return s
 })()
 loading=work
 try{return await work}finally{if(loading===work){loading=null;loadingToken=null}}
}
function codec(key){
 if(key==='topik_v2_new_progress_1')return ['vocab','map']
 if(key==='huongiu_hanja_progress_1')return ['hanja','map']
 if(key==='huongiu_hhv_progress_v1')return ['hhv','hhv']
 if(key==='tienghan.learning.v1')return ['legacy','legacy']
 if(key.startsWith('topik_v22_position_'))return ['positions','single']
 if(key==='huongiu_w52_run_v1')return ['w52','single']
 if(key.startsWith('huongiu_w54_'))return ['w54','single']
 if(key.startsWith('huongiu_w51_'))return ['w51','single']
 return null
}
function encode(key,val,kind){
 if(kind==='single')return {[key]:val}
 if(kind==='map')return obj(val)
 if(kind==='hhv'){
  const r={day:val?.day||1}
  for(const id of val?.mastered||[])r['w:'+id]='mastered'
  for(const id of val?.wrong||[])r['w:'+id]='wrong'
  return r
 }
 const r={}
 for(const [id,status] of Object.entries(obj(val?.words)))r['w:'+id]=status
 for(const x of val?.quizzes||[])r['q:'+JSON.stringify(x)]=x
 for(const x of val?.activity||[])r['a:'+JSON.stringify(x)]=x
 return r
}
function decode(key,doc,kind){
 if(kind==='single')return doc[key]??null
 if(kind==='map')return doc
 if(kind==='hhv')return {day:doc.day||1,mastered:Object.keys(doc).filter(k=>k.startsWith('w:')&&doc[k]==='mastered').map(k=>k.slice(2)),wrong:Object.keys(doc).filter(k=>k.startsWith('w:')&&doc[k]==='wrong').map(k=>k.slice(2))}
 const r={words:{},quizzes:[],activity:[]}
 for(const [k,v] of Object.entries(doc)){if(k.startsWith('w:'))r.words[k.slice(2)]=v;else if(k.startsWith('q:')&&v)r.quizzes.push(v);else if(k.startsWith('a:')&&v)r.activity.push(v)}
 r.quizzes.sort((a,b)=>b.at-a.at);r.activity.sort((a,b)=>b.at-a.at);return r
}
// Each study room captures its own baseline; only changed entries are sent, not a full snapshot.
export function memberStorage(){
 const s=active
 if(!s||s.token!==currentToken())return localStorage
 const baseline=new Map()
 return {
  getItem(key){const c=codec(key);if(!c)return null;const doc=obj(s.docs[c[0]]),value=decode(key,doc,c[1]);baseline.set(key,copy(encode(key,value,c[1])));return value===null?null:JSON.stringify(value)},
  setItem(key,raw){
   const c=codec(key);if(!c)return
   if(s.token!==currentToken()||active!==s)throw Error('SESSION_CHANGED')
   const next=encode(key,JSON.parse(raw),c[1]),old=baseline.get(key)||(c[1]==='single'?{[key]:obj(s.docs[c[0]])[key]}:{}),delta={}
   for(const [k,v] of Object.entries(next))if(!eq(v,old[k]))delta[k]=v
   if(Object.keys(delta).length)dirty(s,{[c[0]]:delta})
   baseline.set(key,copy(next))
  },
  removeItem(key){this.setItem(key,'null')}
 }
}
export function memberAccount(){return active?.token===currentToken()?active.own:null}
async function importOld(s){
 const mark=PREFIX+'legacy-choice'
 if(!localStorage.getItem(mark)){
  const keys=['topik_v2_new_progress_1','huongiu_hanja_progress_1','tienghan.learning.v1','huongiu_hhv_progress_v1'].filter(k=>localStorage.getItem(k))
  if(keys.length&&confirm('Trình duyệt có tiến độ cũ chưa gắn với tài khoản. Chỉ bấm OK nếu đó là tiến độ của chính bạn. Bấm Hủy để giữ nguyên dữ liệu cũ mà không nhập.')){
   const patch={}
   for(const k of keys){const [scope,kind]=codec(k);const entries=encode(k,parse(localStorage.getItem(k)),kind);const doc=obj(s.docs[scope]);for(const [id,v] of Object.entries(entries))if(!Object.hasOwn(doc,id))(patch[scope]??={})[id]=v}
   dirty(s,patch)
  }
  localStorage.setItem(mark,'done')
 }
 // The earlier HHV release used a token fingerprint. Import only the exact token still held.
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s.token))
 if(active!==s||currentToken()!==s.token)return
 const fingerprint=Array.from(new Uint8Array(hash).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('')
 const old=localStorage.getItem('huongiu_hhv_progress_v1_'+fingerprint),flag=s.base+'imported:'+fingerprint
 if(old&&!localStorage.getItem(flag)){
  const patch={};for(const [k,v] of Object.entries(encode('',parse(old),'hhv')))if(!Object.hasOwn(obj(s.docs.hhv),k))patch[k]=v
  dirty(s,{hhv:patch});localStorage.setItem(flag,'done')
 }
}
export function flushMemberState(){return active?sync(active,false):Promise.resolve()}
if(typeof window!=='undefined'){
 window.addEventListener('online',()=>void flushMemberState().catch(()=>{}))
 document.addEventListener('visibilitychange',()=>{if(document.hidden)void flushMemberState().catch(()=>{})})
 setInterval(()=>void flushMemberState().catch(()=>{}),30000)
}

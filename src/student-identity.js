import { supabase } from './supabase-client.js'
import { getExamSession } from './exam-api.js'

// Server resolves the current account. Never accepts a student ID from the browser.
export async function getStudentLabel(){
  const token=getExamSession()
  const {data,error}=await supabase.rpc('huongiu_student_identity_v1',{p_token:token})
  if(error||getExamSession()!==token||!data)return null
  if(data.admin===true)return 'Admin'
  return typeof data.label==='string' ? data.label.trim() || null : null
}

export function attachStudentName(host){
  if(!host||host.querySelector('.hu-student-name'))return
  const row=document.createElement('p')
  row.className='hu-student-name'
  row.textContent='Học viên: Đang xác minh…'
  row.style.fontWeight='600'
  const token=getExamSession()
  host.insertBefore(row,host.children[2]||null)
  getStudentLabel().then(name=>{
    if(!row.isConnected||getExamSession()!==token)return
    row.textContent=name?'Học viên: '+name:'Học viên: Chưa xác định'
  }).catch(()=>{
    if(row.isConnected)row.textContent='Học viên: Chưa xác định'
  })
}

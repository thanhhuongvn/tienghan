// HUONGIU CONTENT PROTECTION FIX2 — deterrence only, not DRM.
import './content-protection.css'

if(typeof window!=='undefined' && typeof document!=='undefined' && !window.__huongiuProtectionV2){
  window.__huongiuProtectionV2=true
  let admin=location.pathname.endsWith('/admin.html')
  const apply=()=>document.documentElement.classList.toggle('hu-copy-protected',!admin)
  apply()
  const editable=target=>target instanceof Element && !!target.closest('input,textarea,[contenteditable]:not([contenteditable="false"])')
  const editSelection=()=>{
    const s=window.getSelection()
    return !!s?.anchorNode && !!s?.focusNode &&
      editable(s.anchorNode.parentElement) && editable(s.focusNode.parentElement)
  }
  const permitted=e=>admin||editable(e.target)||editSelection()
  const block=e=>{if(!permitted(e))e.preventDefault()}
  for(const event of ['copy','cut','selectstart'])document.addEventListener(event,block,true)
  document.addEventListener('dragstart',e=>{if(!permitted(e)&&window.getSelection()?.toString())e.preventDefault()},true)
  document.addEventListener('contextmenu',e=>{
    if(!permitted(e)&&!(e.target instanceof Element&&e.target.closest('a,audio,video')))e.preventDefault()
  },true)
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&['c','x','a'].includes(e.key.toLowerCase())&&!permitted(e))e.preventDefault()
  },true)
  if(!admin)void import('./supabase-client.js').then(({supabase})=>{
    let generation=0
    const refresh=async()=>{
      const n=++generation
      admin=false;apply()
      try{
        const {data,error}=await supabase.rpc('huongiu_listening_admin_v1')
        if(n===generation&&!error){admin=data===true;apply()}
      }catch{/* fail closed */}
    }
    supabase.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'){generation++;admin=false;apply()}
      else setTimeout(refresh,0)
    })
  }).catch(()=>{})
}

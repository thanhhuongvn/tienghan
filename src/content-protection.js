// HUONGIU CONTENT PROTECTION v1: deterrence only, not DRM.
// Preserve selection, pasting, editable controls, keyboard navigation and screen readers.
if(typeof window!=='undefined' && typeof document!=='undefined' && !window.__huongiuProtectionV1){
  window.__huongiuProtectionV1=true;
  let admin=location.pathname.endsWith('/admin.html');
  const editable=target=>target instanceof Element && !!target.closest('input,textarea,[contenteditable]:not([contenteditable="false"])');
  const editSelection=()=>{
    const s=window.getSelection();
    return !!s?.anchorNode && !!s?.focusNode &&
      editable(s.anchorNode.parentElement) && editable(s.focusNode.parentElement);
  };
  const permitted=e=>admin||editable(e.target)||editSelection();
  const block=e=>{if(!permitted(e))e.preventDefault()};
  document.addEventListener('copy',block,true);
  document.addEventListener('cut',block,true);
  document.addEventListener('contextmenu',e=>{
    if(!permitted(e)&&window.getSelection()?.toString())e.preventDefault();
  },true);
  document.addEventListener('dragstart',e=>{
    if(!permitted(e)&&window.getSelection()?.toString())e.preventDefault();
  },true);
  // Admin pages remain usable; elsewhere exempt only a confirmed active admin.
  if(!admin)void import('./supabase-client.js').then(({supabase})=>{
    let generation=0;
    const refresh=async()=>{const n=++generation;admin=false;try{
      const {data,error}=await supabase.rpc('huongiu_listening_admin_v1');
      if(n===generation&&!error)admin=data===true;
    }catch{/* preserve protection */}};
    supabase.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'){generation++;admin=false}
      else setTimeout(refresh,0);
    });
  }).catch(()=>{});
}

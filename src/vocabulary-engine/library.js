import {memberAccount} from '../member-state.js'
// HUONGIU vocabulary catalog. Existing routes, access policy and loader are retained.
import {requiresAccess,checkAccess,renderAccessGate} from './access.js'
import {mountStudy} from './study.js'
import {createVocabularyLoader} from './loader.js'
export const loader=createVocabularyLoader()
const labels={v:'동사',a:'형용사',n:'명사',adv:'부사',etc:'기타',basic:'초급',intermediate:'중급'}
const themes={v:'green',a:'purple',n:'blue',adv:'orange',etc:'pink',basic:'green',intermediate:'purple','topik-basic':'green','topik-intermediate':'blue','topik-1500':'purple','giao-thong':'blue',t01:'orange',t02:'orange',t03:'green',t04:'blue',t05:'pink',t06:'blue',t07:'purple',t08:'green',t09:'orange',t10:'pink',t11:'pink'}
const paths={book:'M3 4h6a3 3 0 0 1 3 3v13a4 4 0 0 0-4-2H3z M21 4h-6a3 3 0 0 0-3 3v13a4 4 0 0 1 4-2h5z',v:'M3 12h4l3-7 4 14 3-7h4',a:'M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h5a3 3 0 0 0 3-3A9 9 0 0 0 12 3z M7 9h.01 M10 6h.01 M15 7h.01',n:'M5 3h14v18H5z M8 7h8m-8 4h8m-8 4h5',adv:'m13 2-9 12h7l-1 8 10-12h-8z',etc:'M4 4h7v7H4z M15 4h5v7h-5z M4 15h7v5H4z M15 15h5v5h-5z','giao-thong':'M5 4h14v13H5z M5 11h14m-11 6-2 4m10-4 2 4M8 14h.01m8 0h.01',t01:'M3 9h18L12 3z M5 10v8m5-8v8m4-8v8m5-8v8M3 20h18',t02:'M6 4h12v14H8a3 3 0 0 0 0 6M6 4v14M9 8h6m-6 4h6',t03:'M20 3C9 3 4 8 4 15a5 5 0 0 0 5 5c7 0 11-8 11-17z M4 21l10-10',t04:'M9 3h6m-4 0v7l-6 9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2l-6-9V3M8 16h8',t05:'M3 12h4l3-5 4 10 3-5h4M12 21 4 13a5 5 0 0 1 8-6 5 5 0 0 1 8 6z',t06:'M3 3v18h18M7 17v-5m5 5V7m5 10V4',t07:'M12 3v17m-7 0h14M3 8h18M5 8l-3 7h6zm14 0-3 7h6z',t08:'m2 9 10-5 10 5-10 5z M6 11v5c4 3 8 3 12 0v-5m4-2v7',t09:'M3 9h18l-2 11H5z M8 9l4-6 4 6',t10:'M4 4h16v16H4z M4 16l5-5 4 4 3-3 4 4 M15 8h.01',hanja:'M3 5h6v5H3z M15 5h6v5h-6z M9 18h6v3H9z M6 10v4h12v-4m-6 4v4'}
const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}
const num=n=>Number(n).toLocaleString('vi-VN')
const pad=n=>String(n).padStart(2,'0')
function icon(name){const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'26',height:'26',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'}))s.setAttribute(k,v);p.setAttribute('d',paths[name]||paths.book);s.append(p);const span=el('span','','hu-vocab-icon');span.append(s);return span}
export function libraryCard(path,ko,vi,detail,key='book',extra=''){const a=el('a','','hu-vocab-tile '+extra);a.href=path.startsWith('/')?path:'#'+path;a.dataset.tone=themes[key]||'pink';const copy=el('div','','hu-vocab-copy');copy.append(el('strong',ko),el('span',vi),el('small',detail));a.append(icon(key),copy,el('span','›','hu-vocab-chevron'));return a}
function back(path,label='Thư viện từ vựng',ko='어휘 목록'){const a=el('a','','hu-vocab-back');a.href='#'+path;a.append(el('span','←'),el('strong',label),el('small',ko));return a}
function hero(ko,vi,detail,tone='pink'){const box=el('header','','hu-vocab-hero');box.dataset.tone=tone;box.append(el('h2',ko),el('strong',vi),el('small',detail));return box}
const grid=cls=>el('div','','hu-vocab-grid '+(cls||''))
function lessonNav(topicPath,ls,current,routeFor){const i=ls.findIndex(l=>l.id===current),nav=el('div','','hu-vocab-lesson-nav');const jump=routeFor||((l)=>topicPath+'/'+l.id);const arrow=(label,idx)=>{const a=el('a',label,'hu-vocab-step');if(idx>=0&&idx<ls.length)a.href='#'+jump(ls[idx]);else{a.setAttribute('aria-disabled','true');a.tabIndex=-1}a.setAttribute('aria-label',label==='←'?'Bài trước':'Bài sau');return a};const select=el('select');select.setAttribute('aria-label','Chọn bài học');for(const l of ls){const o=el('option','Bài '+pad(l.number)+' / '+pad(ls.length)+' · '+l.count+' từ');o.value=l.id;select.append(o)}select.value=current;select.onchange=()=>{const l=ls.find(x=>x.id===select.value);if(l)location.hash=jump(l)};nav.append(arrow('←',i-1),select,arrow('→',i+1));if(ls.length<=12){const chips=el('div','','hu-vocab-lesson-chips');for(const l of ls){const a=el('a',pad(l.number));a.href='#'+jump(l);if(l.id===current)a.setAttribute('aria-current','page');chips.append(a)}nav.append(chips)}return nav}
export function renderLegacyTopics(root,path,book){if(!root||!book)return;const title=root.querySelector('#vocab-book-title'),links=root.querySelector('#vocab-topic-links');if(!title||!links)return;const old=root.querySelector('.hu-vocab-hero');old?.remove();title.hidden=true;title.after(hero(book.name_ko||'TOPIK II 읽기 기출 12회분 어휘',book.name,num(book.topics.reduce((n,t)=>n+t.items.length,0))+' mục từ · '+book.topics.length+' chủ đề'));const a=root.querySelector('a[href="#vocabulary"]');if(a){a.className='hu-vocab-back';a.textContent='← Thư viện từ vựng · 어휘 목록'}links.className='hu-vocab-grid hu-vocab-topics';const topics=[...book.topics].sort((a,b)=>Number(b.id==='t11')-Number(a.id==='t11'));links.replaceChildren(...topics.map(t=>libraryCard(path+'/'+t.id,t.name_ko,t.name,num(t.items.length)+' từ',t.id,t.id==='t11'?'hu-vocab-feature':'')))}
export function renderLegacyRoom(root,{path,book,topic,words,record,language,target}){
 const tail=target.slice(path.length).split('/').filter(Boolean),batchSize=25,total=Math.ceil(words.length/batchSize),selected=tail[0]==='bai'?Number(tail[1]):1;
 const n=Math.max(1,Math.min(total,Number.isInteger(selected)?selected:1)),mode=tail.at(-1)==='flashcards'?'flash':tail.at(-1)==='quiz'?'quiz':undefined;
 const lessons=Array.from({length:total},(_,i)=>({id:String(i+1),number:i+1,count:Math.min(batchSize,words.length-i*batchSize)})),slice=words.slice((n-1)*batchSize,n*batchSize);
 root.replaceChildren(back(path.split('/').slice(0,2).join('/'),'Danh sách chủ đề','주제 목록'),hero(book.name_ko||'TOPIK II 읽기 기출 12회분 어휘',topic.name_ko+' · '+topic.name,num(words.length)+' từ · '+total+' bài',themes[topic.id]),lessonNav(path,lessons,String(n),l=>path+'/bai/'+l.id));
 const convert=w=>({id:w.id,ko:w.word,vi:w.meaning,example_ko:w.example,example_vi:w.translation,source:w.source,alternatives:w.alternatives});
 const lesson={id:path+'/bai/'+n,items:slice.map(convert)};
 if(!memberAccount()){const sign=el('button','Đăng nhập mã để lưu tiến độ trên nhiều thiết bị','v2-study-button');sign.type='button';sign.onclick=()=>renderAccessGate(root,true,()=>renderLegacyRoom(root,{path,book,topic,words,record,language,target}),()=>root.isConnected);root.append(sign)}
 mountStudy(root,lesson,language()==='vi',{initialMode:mode,identity:(book.name_ko||'TOPIK II 읽기 기출 12회분 어휘')+' · '+topic.name+' · Bài '+pad(n),tone:themes[topic.id],legacyRecord:record,distractorPool:words.map(convert)});
}
export function mountLibrary({root,legacy,language}){
 let generation=0;
 return async function render(path){
 const current=++generation,vi=language()==='vi',tr=(k,v)=>vi?v:k;
 root.replaceChildren(el('p',tr('불러오는 중…','Đang tải…')));
 try{
 const data=await loader.catalog();if(current!==generation||location.hash.slice(1)!==path)return;
 const [,,bookId,topicId,lessonId]=path.split('/');
 const book=data.collections.find(c=>c.id===bookId),topic=book?.topics.find(t=>t.id===topicId);
 if(book&&requiresAccess(bookId)){const allowed=await checkAccess();if(current!==generation||location.hash.slice(1)!==path)return;if(!allowed){renderAccessGate(root,vi,()=>render(path),()=>current===generation&&location.hash.slice(1)===path);return}}
 root.replaceChildren();
 if(!bookId){const head=hero('TOPIK 어휘 학습관','Thư viện từ vựng TOPIK','Chọn bộ từ vựng phù hợp với mục tiêu học tập');root.append(head);const g=grid('hu-vocab-books');for(const id of ['topik-basic','topik-intermediate','topik-1500']){const c=data.collections.find(x=>x.id===id);if(c)g.append(libraryCard('vocabulary/new/'+id,c.name_ko,c.name,num(c.count)+' từ · Cần mã',id))}
 g.append(libraryCard(legacy.path,legacy.ko,legacy.vi,'6.800 mục từ · 12 chủ đề','book'));g.append(libraryCard('/hanja.html','흐엉아이유 TOPIK 한자어','Hán Hàn Việt','Chương trình học · Tra cứu · Luyện tập','hanja'));root.append(g);return}
 if(!book||(topicId&&!topic))throw new Error(tr('찾을 수 없습니다.','Không tìm thấy danh mục.'));
 const bookPath='vocabulary/new/'+book.id,topicPath=bookPath+'/'+topicId;
 root.append(back(topic?lessonId?topicPath:bookPath:'vocabulary',lessonId?'Danh sách bài học':topic?'Danh sách từ loại':'Thư viện từ vựng',lessonId?'과 목록':topic?'품사 목록':'어휘 목록'));
 root.append(hero(book.name_ko,topic?(labels[topic.id]||topic.name)+' · '+topic.name:book.name,topic?num(topic.count)+' từ · '+topic.lessons.length+' bài học':num(book.count)+' từ · '+book.topics.length+' nhóm · '+book.topics.reduce((n,t)=>n+t.lessons.length,0)+' bài học',themes[topic?.id||book.id]));
 if(!topic){const g=grid('hu-vocab-topics');for(const t of book.topics)g.append(libraryCard(bookPath+'/'+t.id,labels[t.id]||t.name,t.name,num(t.count)+' từ · '+t.lessons.length+' bài',t.id));root.append(g);return}
 if(!lessonId){const g=grid('hu-vocab-lessons');for(const l of topic.lessons)g.append(libraryCard(topicPath+'/'+l.id,'제 '+l.number+'과','Bài '+pad(l.number),l.count+' từ',topic.id));root.append(g);return}
 const l=topic.lessons.find(x=>x.id===lessonId);if(!l)throw new Error('Không tìm thấy bài học');root.append(lessonNav(topicPath,topic.lessons,lessonId));const lesson=await loader.lesson(book.id,topic.id,lessonId);if(current!==generation||location.hash.slice(1)!==path)return;mountStudy(root,lesson,vi,{identity:book.name_ko+' · '+topic.name+' · Bài '+pad(l.number),tone:themes[topic.id]});
 }catch(e){if(current!==generation||location.hash.slice(1)!==path)return;root.replaceChildren(el('p',e.message));const retry=el('button',tr('다시 시도','Thử lại'),'button button-secondary');retry.onclick=()=>render(path);root.append(retry)}
 }
}

// V2.3 Lite Access
import {
  requiresAccess,
  checkAccess,
  renderAccessGate
} from './access.js'
import {mountStudy} from './study.js'
import {createVocabularyLoader} from './loader.js'
export const loader = createVocabularyLoader()
const labels={v:'동사',a:'형용사',n:'명사',adv:'부사',etc:'기타',basic:'초급',intermediate:'중급'}
function element(tag, text, cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}
export function libraryCard(path, ko, vi, detail){const a=element('a','','v2-library-card');a.href='#'+path;a.append(element('strong',ko),element('span',vi),element('small',detail));return a}
export function mountLibrary({root, legacy, language}){
 let generation=0;
 return async function render(path){
 const current=++generation;const vi=language()==='vi';const tr=(k,v)=>vi?v:k;
 root.replaceChildren(element('p',tr('불러오는 중…','Đang tải…')));
 try{const data=await loader.catalog();if(current!==generation)return;
 const [, , bookId, topicId, lessonId]=path.split('/');
 const book=data.collections.find(c=>c.id===bookId);const topic=book?.topics.find(t=>t.id===topicId);
 if(book && requiresAccess(bookId)){
   const allowed = await checkAccess();
   if(current !== generation)return;
   if(!allowed){
     renderAccessGate(
       root, vi,
       ()=>render(path),
       ()=>current===generation &&
           location.hash.slice(1)===path
     );
     return;
   }
 }

 root.replaceChildren();
 const link=(p,k,v,d)=>libraryCard(p,k,v,d);
 if(!bookId){root.append(element('h2',tr('TOPIK 어휘 학습관','Thư viện từ vựng TOPIK')));const grid=element('div','','v2-library-grid');grid.append(link(legacy.path,legacy.ko,legacy.vi,'6.800 · 12 '+tr('주제 · 무료','chủ đề · Miễn phí')));for(const c of ["topik-basic", "topik-intermediate", "topik-1500"].map(id=>data.collections.find(c=>c.id===id)))grid.append(link('vocabulary/new/'+c.id,'🔒 '+c.name_ko,c.name,`${c.count.toLocaleString('vi-VN')} ${tr('개 · 회원 전용','mục từ · Cần mã')}`));const map=element('a','','v2-library-card');map.href='/hanja.html';map.append(element('strong','🔒 흐엉아이유 TOPIK 한자어'),element('span','Từ vựng TOPIK Hán Hàn Việt huongiu'),element('small','Giải mã gốc Hán – Mở rộng vốn từ'));grid.append(map);root.append(grid);return;}
 if(!book|| (topicId&&!topic))throw new Error(tr('찾을 수 없습니다.','Không tìm thấy danh mục.'));
 root.append(link(topicId?'vocabulary/new/'+book.id:'vocabulary',tr('← 돌아가기','← Quay lại'),'',''),element('h2',tr(book.name_ko,book.name)));
 const grid=element('div','','v2-library-grid');root.append(grid);
 if(!topic){for(const t of book.topics)grid.append(link(`vocabulary/new/${book.id}/${t.id}`,labels[t.id]||t.name,t.name,`${t.count} · ${t.lessons.length} ${tr('과','bài')}`));return;}
 root.insertBefore(element('h3',tr(labels[topic.id]||topic.name,topic.name)),grid);
 if(!lessonId){for(const l of topic.lessons)grid.append(link(`vocabulary/new/${book.id}/${topic.id}/${l.id}`,`제 ${l.number}과`,`Bài ${l.number}`,`${l.count} ${tr('개','từ')}`));return;}
 const lesson=await loader.lesson(book.id,topic.id,lessonId);if(current!==generation)return;grid.remove();mountStudy(root,lesson,vi);
 }catch(e){if(current!==generation)return;root.replaceChildren(element('p',e.message));const retry=element('button',tr('다시 시도','Thử lại'),'button button-secondary');retry.onclick=()=>render(path);root.append(retry);}
 }
}

const norm=v=>String(v??'').normalize('NFC').trim();
export function hanjaQuiz(item,items,mode,random=Math.random){
 const pk=mode==='hanja-ko'?'hanja':'ko', ak=mode==='hanja-ko'?'ko':'han_viet';
 const prompt=norm(item[pk]),answer=norm(item[ak]);
 const ambiguous=new Set(items.filter(x=>norm(x[pk])===prompt).map(x=>norm(x[ak])));
 const options=[...new Set(items.map(x=>norm(x[ak])).filter(v=>v&&!ambiguous.has(v)))];
 for(let i=options.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}
 const choices=[answer,...options.slice(0,3)];for(let i=choices.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];}
 return {prompt:ambiguous.size>1?`${prompt} · ${mode==='hanja-ko'?item.vi:item.hanja+' · '+item.vi}`:prompt,answer,options:choices};
}
export function relatedHanja(item,items){const chars=new Set([...norm(item.hanja)].filter(c=>/\p{Script=Han}/u.test(c)));return items.filter(x=>x.id!==item.id&&[...norm(x.hanja)].some(c=>chars.has(c)));}

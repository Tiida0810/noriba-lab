'use strict';
async function makeFirstLessonPages(doc){
 const f=doc.firstLesson,pages=[];
 const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754;
 const ctx=canvas.getContext('2d');let y=0,title='';
 const write=(v,x,yy,size=29,color='#16324f',bold=false)=>{ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+size+'px Meiryo, sans-serif';ctx.fillText(v,x,yy)};
 function begin(label){title=label;ctx.fillStyle='white';ctx.fillRect(0,0,1240,1754);ctx.fillStyle='#1451b5';ctx.fillRect(0,0,1240,18);write('のりば設計室 ／ わたしのまちの交通探究ノート',80,88,29,'#1853a8',true);write('第1回　ふだんのお出かけ',80,166,46,'#112d4c',true);write(label,80,221,30,'#086a60',true);y=285;}
 async function finish(){write('自分の経験や想像、ほかの人の立場から考えた学習の記録です。',80,1664,24,'#395572');write('地域の交通を学ぶ ／ 第1回の記録',80,1712,24,'#395572');const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));pages.push(new Uint8Array(await blob.arrayBuffer()));}
 function wrapText(value){ctx.font='28px Meiryo, sans-serif';const lines=[];for(const part of String(value||'（未記入）').split('\n')){let line='';for(const c of part){if(ctx.measureText(line+c).width>1050){lines.push(line);line=''}line+=c;}lines.push(line)}return lines;}
 async function block(label,value){
  const lines=wrapText(value);
  async function nextPage(){await finish();begin(title.replace(/（続き）$/,'')+'（続き）');}
  if(y+100>1588)await nextPage();
  write(label,80,y,28,'#144ca7',true);y+=47;
  for(const line of lines){if(y>1560)await nextPage();write(line,100,y,28);y+=38;}
  y+=15;ctx.fillStyle='#cedbeb';ctx.fillRect(80,y-12,1080,2);y+=20;
 }

 await document.fonts.ready;
 begin('① 思い出す ／ ② 行きと帰り');
 for(const [i,t] of f.trips.entries())await block('お出かけ '+(i+1)+(i===f.selected?'　【選んだお出かけ】':''),'行き先：'+(t.place||'（未記入）')+'\n行き方：'+(t.mode||'（未記入）'));
 await block('どのようにして帰りましたか？',f.returnWay);
 await block('行きと帰りで、どんなことに気づきましたか？',f.observation);
 await finish();begin('③ もしも ／ ④ 立場を変える');
 await block('選んだお出かけ',f.selected<0?'（未選択）':f.trips[f.selected].place+' ／ '+f.trips[f.selected].mode);
 await block('雨が降ってきたら、どのようにして帰りますか？',f.rainWay);
 await block('なぜ、そう考えましたか？',f.rainReason);
 await block('長い距離を歩くことが難しい人は、どのようなことで困ると思いますか？',f.difficulty);
 await block('その人が安心して帰るには、どんな方法があるとよいですか？',f.idea);
 await finish();
 if(doc.notes[0].some(v=>v.trim())){begin('以前の第1回の回答（改訂前の記録）');for(const [i,q] of prompts[0].entries())await block(q,doc.notes[0][i]);await finish();}
 return pages;
}

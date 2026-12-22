'use strict';
const $=id=>document.getElementById(id),q=sel=>document.querySelector(sel);
const ico=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>',arrow=ico('M4 12h16m-7-7 7 7-7 7'),back=ico('M20 12H4m7-7-7 7 7 7'),locationIcon=ico('M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0');
const tree=(x,y,s=1,c='#41ac87')=>'<g transform="translate('+x+' '+y+') scale('+s+')"><path d="M-2 0 Q-35 1-22-25Q-9-67 9-50Q26-27 22-11Q19 2-2 0" fill="'+c+'"/><path d="M0 14v-41m0 14 9-9" stroke="#22556c" stroke-width="4" stroke-linecap="round"/></g>';
const rect=(x,y,w,h,r,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>';
const rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),wrap=(h,sub,tag,content)=>'<div class="intro"><h1>'+h+'</h1><p>'+sub+'</p><span class="pill">'+tag+(ex?'<span class="stamp">記入例</span>':'')+'</span></div>'+content,
panel=(a,c='')=>'<div class="panel '+c+'">'+a+'</div>',cols=(a,b,t='1fr 1fr',cl='')=>'<div class="cols '+cl+'" style="grid-template-columns:'+t+'">'+a+b+'</div>',tip=a=>'<div class="tip">'+a+'</div>',flag=a=>'<span class="flag">'+a+'</span>',small=a=>'<p class="mini7">'+a+'</p>',pair=(h,t)=>'<div class="line7"><h3>'+h+'</h3><p>'+t+'</p></div>';
function topOfPage(){window.scrollTo(0,0);$('stage').focus({preventScroll:true})}
function size(){if(matchMedia('(max-width:980px),(max-height:555px)').matches){$('app').style.transform='';document.body.style.overflow='auto';return}const f=Math.min(1,innerWidth/1360,innerHeight/800);$('app').style.transform='translateX('+Math.max(0,(Math.min(innerWidth,1360)-1360*f)/2)+'px) scale('+f+')';document.body.style.overflow='hidden'}
const embedded=window.parent!==window;
$('exit').onclick=()=>{if(embedded)window.parent.postMessage('course-home',location.origin);else if(Notebook.leave())location.assign('../')};
$('explore').hidden=!embedded;
$('explore').onclick=()=>window.parent.postMessage('course-explore',location.origin);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&embedded&&!document.querySelector('dialog[open]')&&!e.isComposing)$('exit').click()});
document.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.alt='写真を開けませんでした。通信を確認してください。'},true);
// Sources are linked through the review panel.
let n=1,s=0,scale=1,ex=false,answers={},route=2,region=2;
const notes=[[]]; // Previous first-lesson notes are read in legacy.html only.
const {order}=WorkshopState;
const lessons=[
 ['ふだんのお出かけ','思い出す','行きと帰り','もしも','立場を変える'],
 ['まちの交通','乗り物を知る','地図で探す','写真で探す','説明する'],
 ['移動の困りごと','目印を探す','距離を考える','坂を調べる','課題を決める'],
 ['人口の変化','人口を比べる','年齢で見る','考えを選ぶ','計画する','確かめて記録する'],
 ['10年後の中間市','未来を想像','地域で比べる','困りごとを共有','工夫を出し合う','案を選ぶ'],
 ['まちへの提案','資料を選ぶ','下書き','聞き合う','発表する']
];
const idNow=()=>order[n-1][s];
const stepNumbers=['1234','1234','1234','12344','12334','1234'];
const materialLinks='<a target="_blank" rel="noopener" href="shop.html">お店の図と写真 ↗</a>　<a target="_blank" rel="noopener" href="bus.html">路線バス調査 ↗</a>　<a target="_blank" rel="noopener" href="sources.html">資料と出典 ↗</a>';
function buttons(){
 const last=s===order[n-1].length-1;
 $('back').hidden=!(s||n>1);
 $('next').disabled=n===1&&!LessonOne.canContinue(s);
 $('next').innerHTML=(last?(n===6?'振り返りを書く':'第'+(n+1)+'回へ'):lessons[n-1][s+2])+arrow;
 $('review').textContent=n===6&&s>=2?'下書き・記録':'記録・資料';
 q('.print7').textContent=idNow()==='64'?'発表シートを印刷':'印刷する';
 Notebook.update();
}
function switchView(id,i){
 const hill=id==='33';
 if(hill){
   route=i;
   q('.charttitle33').textContent=variants[id][i][0];
   q('.chart33').innerHTML=variants[id][i][1];
 }else{
   region=i;
   $('map52').innerHTML=variants[id][i];
   document.querySelectorAll('[data-region]').forEach((row,j)=>row.classList.toggle('selected52',j===i));
 }
 document.querySelectorAll(hill?'[data-route33]':'#stage [data-select]').forEach((b,j)=>{
   b.setAttribute('aria-pressed',String(i===j));
   b.onclick=()=>{switchView(id,j);Notebook.update()};
 });
}
function draw(){
 const id=idNow(),stage=$('stage');
 $('sceneCSS').textContent=styles[id]||'';
 $('lesson').value=n;
 $('steps').innerHTML=lessons[n-1].slice(1).map((t,i)=>{
   const label=activities[order[n-1][i]]?.label||'第1回 '+t;
   return '<button type="button" class="step '+(i===s?'on':i<s?'done':'')+'" aria-label="'+label+'" '+(i===s?'aria-current="step"':'')+'><b>'+stepNumbers[n-1][i]+'</b>'+t+'</button>'
 }).join('');
 $('steps').querySelectorAll('button').forEach((el,i)=>el.onclick=()=>{if(n!==1||i===0||LessonOne.canContinue(0))go(n,i);else alert('お出かけを３件以上書き、１件を選びましょう。')});
 stage.dataset.scene=id;
 stage.innerHTML=n===1?LessonOne.render(s):templates[id];
 if(n===1)LessonOne.bind();
 if(id==='21')q('.paper21').querySelectorAll('p').forEach((el,i)=>el.textContent=firstLesson[i?'idea':'difficulty']||'（まだ書いていません）');
 if(id==='33'||id==='52')switchView(id,id==='33'?route:region);
 if(n>1)stage.querySelectorAll('textarea,input').forEach(e=>{
   const radio=e.type==='radio',key=radio?e.name:e.id;
   if(radio)e.checked=e.value===answers[key];else e.value=answers[key];
   e.oninput=()=>{answers[key]=e.value;Notebook.update()};
 });
 stage.querySelectorAll('[data-zoom]').forEach(e=>{
   e.onclick=()=>{openDialog('図と写真','<img class="zoomView" alt="'+esc(e.alt)+'" src="'+e.getAttribute('src')+'">')};
   e.onkeydown=ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();e.click()}};
 });
 stage.querySelectorAll('.mapcanvas22,.map32,.chart33,.chart41,.chart42,.map52,.chart51').forEach(el=>{
   el.tabIndex=0;
   if(el.scrollWidth>el.clientWidth){
     el.insertAdjacentHTML('afterend','<small class="swipe">左右に動かすと全体を見られます。</small>');
     el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;
   }
 });
 stage.scrollTop=0;
 buttons();
}
function go(lesson,step){closeReview();n=lesson;s=step;draw();topOfPage()}
$('lesson').innerHTML=lessons.map((l,i)=>'<option value="'+(i+1)+'">第'+(i+1)+'回　'+l[0]+'</option>').join('');
$('lesson').onchange=()=>go(+$('lesson').value,0);
$('next').onclick=()=>{
 if(idNow()==='64')return reflect();
 if(s+1<order[n-1].length)go(n,s+1);else go(n+1,0);
};
$('back').innerHTML=back+'もどる';
$('back').onclick=()=>s?go(n,s-1):go(n-1,order[n-2].length-1);
function closeReview(){const d=$('reviewDialog');if(d){d.close();d.remove()}}
function openDialog(title,html){
 closeReview();
 const d=document.createElement('dialog');d.id='reviewDialog';
 d.setAttribute('aria-labelledby','reviewTitle');
 d.innerHTML='<div class="dialogTop"><h2 id="reviewTitle">'+title+'</h2><button id="dismiss">閉じる</button></div>'+html;
 document.body.append(d);$('dismiss').onclick=closeReview;d.onclose=()=>d.remove();d.showModal();return d;
}
function reflect(){
 openDialog('一人ずつ振り返ろう','<label for="reflection">'+activities['64'].fields.reflection+'を書きましょう。</label><textarea id="reflection" maxlength="420"></textarea><button id="finishBook">保存・進み具合へ</button>');
 const field=$('reflection');field.value=answers.reflection;
 field.oninput=()=>{answers.reflection=field.value;Notebook.update()};field.focus();
 $('finishBook').onclick=()=>{closeReview();$('manage').click()};
}
function answerText(values,k){
 const v=values[k];
 return (k==='thought43'?['A　減ったといえる','B　増えたといえる','C　この資料だけでは増減はわからない'][v]:v)||'（未記入）';
}
function recordHTML(i,links=true){
 const block=(label,value)=>'<dt>'+esc(label)+'</dt><dd>'+esc(value||'（未記入）')+'</dd>';
 const f=firstLesson;
 if(i===0)return '<dl>'+f.trips.map((t,j)=>block('お出かけ '+(j+1)+(j===f.selected?'（選択）':''),[t.place,t.mode].filter(Boolean).join(' ／ '))).join('')+
 ['returnWay','observation','rainWay','rainReason','difficulty','idea'].map((k,j)=>block(['帰り方','行きと帰り','雨の日の帰り方','理由','困りごと','安心して帰る工夫'][j],f[k])).join('')+'</dl>';
 return order[i].map((id,j)=>{
  const a=activities[id],fields=Object.entries(a.fields);
  return '<h3>'+a.label+(links?' <button data-jump="'+i+','+j+'">画面を開く</button>':'')+'</h3><dl>'+
   (fields.length?fields.map(([k,v])=>block(v,answerText(answers,k))).join(''):'<dd>'+a.mode+'</dd>')+'</dl>';
 }).join('');
}
$('review').onclick=()=>{
 const d=openDialog('記録・資料', '<p>'+materialLinks+'</p>'+order.map((_,i)=>'<details '+(i===n-1||i===n-2?'open':'')+'><summary>第'+(i+1)+'回　'+lessons[i][0]+'</summary>'+recordHTML(i)+'</details>').join(''));
 d.querySelectorAll('[data-jump]').forEach(el=>el.onclick=()=>{const [i,j]=el.dataset.jump.split(',').map(Number);go(i+1,j)});
 if(n===6&&s>=2)d.querySelectorAll('details')[4].open=false;
};
function printSheet(){
 const sheet=document.createElement('article');sheet.id='printSheet';
 sheet.innerHTML='<h1>第'+n+'回　'+lessons[n-1][0]+'</h1>'+(n===6?'':$('stage').innerHTML)+recordHTML(n-1,false);
 sheet.querySelectorAll('textarea,input,.swipe').forEach(e=>e.remove());
 document.body.append(sheet);window.print();sheet.remove();
}

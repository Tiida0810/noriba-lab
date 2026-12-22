/* Lesson 1: reviewed daily travel activities. */
let firstLesson=Grade6State.initial().firstLesson;
const LessonOne=(()=>{
 const attribute=v=>esc(v).replaceAll('"','&quot;');
 const read=v=>esc(v||'（まだ書いていません）');
 const selected=()=>firstLesson.trips[firstLesson.selected]||{place:'',mode:''};
 const count=()=>firstLesson.trips.filter(t=>t.place.trim()&&t.mode.trim()).length;
 const ready=()=>count()>=3&&!!selected().place.trim()&&!!selected().mode.trim();
 const question=(id,label,limit=100)=>'<label>'+label+'<textarea id="'+id+'" data-l1="'+id+'" maxlength="'+limit+'">'+esc(firstLesson[id])+'</textarea></label>';
 const genericPin='<svg width="54" height="54" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 56S13 34 13 23a19 19 0 0 1 38 0C51 34 32 56 32 56Z" fill="#4781dc" stroke="#25466c" stroke-width="2.5"/><circle cx="32" cy="23" r="8" fill="white"/></svg>';
 const notebookIcon='<svg width="136" height="98" viewBox="0 0 160 110" aria-hidden="true"><rect x="26" y="8" width="102" height="90" rx="10" fill="white" stroke="#3263a9" stroke-width="3"/><path d="M44 8v90M19 25h15m-15 20h15m-15 20h15m-15 20h15M58 30h52M58 53h52M58 76h35" stroke="#3263a9" stroke-width="3" stroke-linecap="round"/></svg>';
 const drawRain=()=>{
 const distant=[[0,76,40],[40,55,37],[80,91,65],[150,65,43],[202,90,28],[232,76,32],[267,84,34],[307,70,41],[353,56,34],[399,89,37],[490,60,48],[539,40,32]].map(([x,y,w],i)=>rect(x,y,w,141-y,2,i%2?'#8faed0':'#a1bfd9')+rep(3,k=>rect(x+6,y+7+k*12,w-12,5,1,'#c1d7e8'))).join('');
 const house=(x,y,z,c,roof)=>'<g transform="translate('+x+' '+y+') scale('+z+')" stroke="#32587c" stroke-width="2.2" stroke-linejoin="round">'+
 '<path fill="'+c+'" d="M0 0h78v-55H0Z"/><path fill="'+roof+'" d="M-6-55 12-78H66L84-55Z"/><path d="M0-51H78" stroke="#38556b" opacity=".24" stroke-width="5"/>'+
 '<path d="M8-43H29V-26H8ZM49-43H70V-26H49Z" fill="#ffdf8c"/><path d="M18-43v17m41-17v17" stroke-width="1.5"/><path d="M10-16H30V-5H10ZM39 0v-19h16V0" fill="#79adc9"/><path d="M60-16H69V-6H60Z" fill="#fff4bf"/></g>';
 const block=(x,y,z,c)=>'<g transform="translate('+x+' '+y+') scale('+z+')" stroke="#345b7c" stroke-width="2">'+rect(0,-99,74,99,2,c)+rect(-3,-103,80,6,2,'#4a7295')+rep(3,j=>rep(3,k=>rect(8+22*k,-88+24*j,13,15,1,(j+k)%3===0?'#ffe19c':'#93c0de')))+rect(23,-18,28,18,0,'#658dab')+'</g>';
 const puddle=(x,y,z)=>'<g transform="translate('+x+' '+y+') scale('+z+')"><ellipse rx="40" ry="4.8" fill="#659cce"/><g fill="none" stroke="#f0faff" stroke-width="1.3"><ellipse cx="-10" rx="11" ry="2.3"/><ellipse cx="17" cy="-1" rx="7" ry="1.5"/></g></g>';
 return '<svg class="rain" viewBox="0 0 560 188" role="img" aria-label="雨の降る街並み">'+
 '<defs><linearGradient id="sky3" x2="0" y2="1"><stop stop-color="#91b6e0"/><stop offset=".7" stop-color="#d9edfb"/></linearGradient><linearGradient id="road3" x2="0" y2="1"><stop stop-color="#7398bd"/><stop offset="1" stop-color="#b4d1e6"/></linearGradient></defs>'+
 rect(0,0,560,188,0,'url(#sky3)')+
 '<path fill="#759aca" d="M0 0H560V24q-22 15-52 0q-27 22-66 0q-28 8-51-7q-35 22-66 9q-40 33-88 6q-34 12-69-7q-24 15-55 7q-30 16-61-1q-20 16-52 9Z"/>'+
 '<path fill="#eef7fc" opacity=".85" d="M121 53a19 19 0 0 1 26-15a26 26 0 0 1 48 1a18 18 0 0 1 22 14ZM324 45a14 14 0 0 1 17-12a25 25 0 0 1 43-3a19 19 0 0 1 23 15Z"/>'+
 distant+'<path d="M0 125Q140 110 289 121T560 114V153H0Z" fill="#7ba9a9"/><path d="M0 128H560V188H0Z" fill="#d0dfea"/><path d="M263 126H303L535 188H20Z" fill="url(#road3)"/><path d="M251 127L0 185M313 127L560 185" stroke="#6584a3" stroke-width="3"/>'+
 house(191,129,.53,'#e1eff3','#5b87af')+house(317,129,.56,'#f3deb9','#6e8cb2')+block(136,136,.78,'#f6eee0')+house(54,144,1.04,'#ffe4b6','#d17665')+block(-24,152,1.12,'#c4dce4')+house(368,136,.8,'#e5eefc','#4a78a3')+block(438,145,1.05,'#ffe8bb')+house(503,150,1.18,'#e6edf5','#527a9b')+
 tree(35,139,1.2,'#238579')+tree(134,132,.89,'#4da388')+tree(206,123,.53,'#368d80')+tree(356,123,.57,'#3d9b85')+tree(436,132,.96,'#328577')+tree(535,139,1.24,'#41a28b')+
 '<path d="M272 132h13m-7 7h28m-58 13h39m-76 28h65m49-21h39" stroke="#dcebf2" stroke-width="2.5" stroke-linecap="round"/>'+
 puddle(50,162,.73)+puddle(163,177,1.1)+puddle(259,143,.47)+puddle(360,175,1.21)+puddle(499,159,.65)+
 '<g stroke-linecap="round">'+rep(91,i=>{const x=5+((83*i+Math.floor(i/7)*29)%560),y=((i*59+Math.floor(i/9)*19)%172);return '<path d="M'+x+' '+y+'l-4 '+(8+i%6)+'" stroke="'+(y<70?'#2e78bd':'#eaf8ff')+'" opacity="'+(y<70?.75:.88)+'" stroke-width="'+(i%4?1.7:2.5)+'"/>'})+'</g></svg>'
};
 function legacy(){return notes[0].some(v=>v.trim())?'<button type="button" class="legacy-l1" onclick="LessonOne.showLegacy()">以前の第1回の回答を見る</button>':''}
 function screen0(){
  const rows=firstLesson.trips.map((t,i)=>'<div class="tripgrid tripitem"><b>'+(i+1)+(i>=3?'<small>書けたら</small>':'')+'</b><span class="mobile-field-label place-label" aria-hidden="true">行き先</span><span class="mobile-field-label mode-label" aria-hidden="true">行き方</span><input type="text" data-trip="'+i+'" data-part="place" aria-label="'+(i+1)+'番の行き先" maxlength="80" value="'+attribute(t.place)+'"><input type="text" data-trip="'+i+'" data-part="mode" aria-label="'+(i+1)+'番の行き方" maxlength="80" value="'+attribute(t.mode)+'"><label><input type="radio" name="tripChoice" data-select="'+i+'" aria-label="'+(i+1)+'番を選ぶ" '+(i===firstLesson.selected?'checked ':'')+(!t.place.trim()||!t.mode.trim()?'disabled':'')+'></label></div>').join('');
  const left=panel('<div class="titleline"><h2>お出かけを３〜５件、自由に書こう。</h2><span class="count" aria-live="polite">'+count()+'件 記入済み</span></div><div class="tripgrid labels"><span>番号</span><span>どこへ行きましたか？</span><span>どのようにして行きましたか？</span><span>選ぶ</span></div>'+rows+'<p class="rem">同じ行き方が何回あってもいいよ。名前や住所は書かないでね。</p>');
  const right=panel('<div class="titleline"><h2>選んだお出かけ</h2><span class="which"></span></div><div class="town11">'+notebookIcon+'</div><div class="resultA"><div><span>行き先</span><b id="placeA"></b></div><div><span>行き方</span><b id="modeA"></b></div></div><p id="selection-help">３件以上書いたら、表の「選ぶ」の丸を１つ押そう。</p>'+tip('<strong>次は「行きと帰り」</strong>行きと帰りで、同じところやちがうところを探してみよう。'),'soft');
  return wrap('最近、どこへ行きましたか？　どのようにして行きましたか？','想像したお出かけでもいいよ。想像したものには「想像」と書き、行きと帰りを比べたいものを１つ選ぼう。','自分の暮らし',legacy()+cols(left,right,'1.78fr 1fr','multiA'));
 }
 function screen1(){
  const t=selected(),end='<div>'+genericPin+'<b>'+read(t.place)+'</b></div>';
  const left='<section class="in2"><div class="head2"><h2><span class="ribbon">→</span>行き</h2><small>①で選んだお出かけ</small></div><div class="route2"><div>出発した場所</div><span class="route-arrow">→</span>'+end+'</div><div class="caption2">①に書いた行き方</div><div class="val2">'+read(t.mode)+'</div></section>';
  const right='<section class="out2"><div class="head2"><h2><span class="ribbon">←</span>帰り</h2></div><div class="route2"><div>帰った場所</div><span class="route-arrow">←</span>'+end+'</div><label>どのようにして帰りましたか？<input type="text" id="returnWay" data-l1="returnWay" maxlength="100" value="'+attribute(firstLesson.returnWay)+'"></label></section>';
  const bottom='<section class="notes2"><div>'+question('observation','行きと帰りで、どんなことに気づきましたか？')+'<div class="note2">同じだったことだけでも、ちがったことだけでも大丈夫です。</div></div><div class="hint2"><h3>比べるヒント</h3><div class="icons2"><div>'+ico('M5 8h14l2 14H3L5 8M8 8V5a4 4 0 0 1 8 0v3')+'荷物</div><div>'+ico('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l4 2')+'かかった時間</div><div>'+ico('M7 17a4 4 0 0 1 0-8 6 6 0 0 1 11 0 4 4 0 0 1 0 8M8 20l-1 2m6-2-1 2m6-2-1 2')+'天気</div></div></div></section>';
  return wrap('行きと帰りを比べてみましょう','①で選んだお出かけについて、帰り方を書いてから、行きと帰りの様子を比べましょう。','自分の暮らし','<div class="pair2">'+left+right+bottom+'</div>');
 }
 function screen2(){
  const t=selected();
  const left='<section class="past"><h2>①と②で書いたお出かけ</h2><div class="card3"><div class="facts"><div><span class="caption">行き先</span><b>'+read(t.place)+'</b></div><div><span class="caption">帰り方</span><b>'+read(firstLesson.returnWay)+'</b></div></div><div class="recall3"><span class="caption">②で気づいたこと</span>'+read(firstLesson.observation)+'</div></div><div class="situation"><b>もしも</b><span>'+esc(t.place||'選んだ場所')+'を出るときに、雨が降ってきたら…</span></div>'+drawRain()+'</section>';
  const right='<section class="reply">'+question('rainWay','どのようにして帰りますか？')+question('rainReason','なぜ、そう考えましたか？')+'<div class="hint3"><b>迷ったときは</b>何がわかれば帰り方を決められそうですか？<br>知りたいことを上の欄に書いてもかまいません。</div></section>';
  return wrap('帰るときに雨が降ってきたら、どうしますか？','②と同じ帰り方でも、別の帰り方でもかまいません。自分の考えと、その理由を書きましょう。','自分の暮らし','<div class="what3">'+left+right+'</div>');
 }
 function screen3(){
  const t=selected();
  const left='<section class="prior4"><h2>③で考えた雨の日の帰り方</h2><div class="pic4">'+drawRain()+'</div><div class="record4"><b>'+esc(t.place||'選んだ場所')+'からの帰り道</b><p>'+read(firstLesson.rainWay)+'</p><p>'+read(firstLesson.rainReason)+'</p></div></section>';
  const right='<section class="questions4">'+question('difficulty','<span>1</span>その人は、どのようなことで困ると思いますか？')+question('idea','<span>2</span>その人が安心して帰るには、どんな方法があるとよいですか？')+'</section>';
  const bottom='<section class="bridge4"><div><b>第１回のまとめ</b><p>自分は困らずに帰れても、同じ帰り方では困る人がいるかもしれません。</p></div><div class="future4">'+genericPin+'<div><b>これから調べること</b><strong>あなたが考えた方法は、中間市で使えるでしょうか？</strong><p>地図や交通データで、中間市の乗り物や乗り場を調べましょう。</p></div></div></section>';
  return wrap('みんなも同じように帰れるでしょうか？','雨が降る中、長い距離を歩くことが難しい人が、あなたと同じ場所から帰るとします。','ほかの人の立場で','<div class="people4">'+left+right+bottom+'</div>');
 }
 function updateSelection(){
  if(n!==1||s!==0)return;
  document.querySelectorAll('[data-select]').forEach(e=>{const t=firstLesson.trips[+e.dataset.select];e.disabled=!t.place.trim()||!t.mode.trim();if(e.disabled&&e.checked){firstLesson.selected=-1;e.checked=false}});
  const t=selected();q('.count').textContent=count()+'件 記入済み';q('.which').textContent=firstLesson.selected<0?'未選択':(firstLesson.selected+1)+'番';$('placeA').textContent=t.place||'―';$('modeA').textContent=t.mode||'―';$('selection-help').hidden=ready();
 }
 function bind(){
  if(n!==1)return;
  document.querySelectorAll('[data-trip]').forEach(e=>e.oninput=()=>{firstLesson.trips[+e.dataset.trip][e.dataset.part]=e.value;updateSelection();buttons()});
  document.querySelectorAll('[data-select]').forEach(e=>e.onchange=()=>{firstLesson.selected=+e.dataset.select;updateSelection();buttons()});
  document.querySelectorAll('[data-l1]').forEach(e=>e.oninput=()=>{firstLesson[e.dataset.l1]=e.value;buttons()});
  updateSelection();
 }
 function canContinue(step){return step!==0||ready()}
 function showLegacy(){
  const dialog=document.createElement('dialog');dialog.className='legacy-dialog';
  const title=document.createElement('h2');title.textContent='以前の第1回の回答';dialog.append(title);
  ['2036年の自分は、だれとどこへ行きたい？','写真でわかったことと、わからないことは？','10年後も出かけやすくするために、何を調べたい？'].forEach((v,i)=>{const h=document.createElement('h3'),p=document.createElement('p');h.textContent=v;p.textContent=notes[0][i]||'（未記入）';dialog.append(h,p)});
  const close=document.createElement('button');close.textContent='閉じる';close.onclick=()=>dialog.close();dialog.append(close);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
 }
 return {render:step=>[screen0,screen1,screen2,screen3][step](),bind,canContinue,showLegacy};
})();

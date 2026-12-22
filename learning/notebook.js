'use strict';
const Notebook=(()=>{
  const modern=typeof WorkshopState!=='undefined';
  const keyName=modern?'noriba:learning:2036:v3':'noriba:learning:2036:v1',state=modern?WorkshopState:Grade6State,root=$('book'),host=$('app');
  let active=false,steps=[],reached=[],secret=null,salt='',prior=null,last='',pending=0,error='',busy=false,seq=0,saves=Promise.resolve();
  const snapshot=()=>modern?{...state.initial(),n,s,firstLesson,steps,reached,answers,route,region}:({ ...state.initial(),n,s,scale,radius,mark,choice,notes,picked,proof,policy,group,guess,firstLesson,steps,reached });
  const serialize=()=>JSON.stringify(snapshot());
  const changed=()=>active&&serialize()!==last;
  const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const fresh=len=>b64(crypto.getRandomValues(new Uint8Array(len)));
  const storage=()=>{try{return localStorage.getItem(keyName)}catch{return undefined}};
  async function derive(pass,saltText){
    const subtle=crypto.subtle;
    const raw=await subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);
    return subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes(saltText),iterations:600000},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  function status(){
    if(error)return error;
    if(secret)return pending?'自動保存中…':'この端末に自動保存済み';
    return changed()?'共有用　終わる前にファイルを保存しよう。':'ファイルと同じ内容です。';
  }
  function signal(){
    if(!active)return;
    $('where').textContent=modern?status():(n===6&&$('next').disabled?'書き終わると進めます。 ':'')+status();
    $('where').classList.toggle('warn',!!error);
    if($('saveState'))$('saveState').textContent=status();
  }
  function update(){
    if(!active)return;
    steps[n-1]=s;if(s===lessons[n-1].length-2)reached[n-1]=true;
    const text=serialize();
    if(!secret||error||(!pending&&text===last)){signal();return}
    const token=++seq;
    pending++;signal();
    saves=saves.then(async()=>{
      if(token!==seq||!active||!secret||error)return;
      const iv=fresh(12),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:bytes(iv)},secret,new TextEncoder().encode(text));
      if(token!==seq||!active)return;
      const raw=JSON.stringify({salt,iv,data:b64(cipher)});
      if(storage()!==prior)throw Error('conflict');
      localStorage.setItem(keyName,raw);
      prior=raw;last=text;
    }).catch(()=>{error='自動保存できません。学習ファイルに保存してください。'}).finally(()=>{pending--;signal()});
  }
  function open(doc,local=false){
    if(modern)({n,s,firstLesson,steps,reached,answers,route,region}=doc);
    else ({n,s,scale,radius,mark,choice,notes,picked,proof,policy,group,guess,firstLesson,steps,reached}=doc);
    active=true;error='';ex=false;
    if(!local){secret=null;salt='';prior=null}
    last=doc.steps.some(v=>v>=0)?serialize():'';
    if(last)progress();else resume();
  }
  function resume(){
    if(busy&&$('pdfBook'))return;
    root.hidden=true;root.replaceChildren();host.hidden=false;
    document.body.classList.remove('inBook');size();draw();topOfPage();
  }
  function clear(){
    active=false;seq++;secret=null;prior=null;last='';salt='';error='';
    if(modern){closeReview();({n,s,firstLesson,steps,reached,answers,route,region}=state.initial())}
    else ({n,s,scale,radius,mark,choice,notes,picked,proof,policy,group,guess,firstLesson,steps,reached}=state.initial());
    $('stage').replaceChildren();$('steps').replaceChildren();$('lesson').value=1;
  }
  const icons=['<path d="M6 2h9l4 4v5M14 2v5h5M5 2H3v20h8M7 10h5M7 14h3M13 18l7-7 2 2-7 7-3 1z"/>','<path d="M3 6v6h6M3 12a9 9 0 1 1 2 6M12 7v5l4 2"/>'];
  function icon(i){return '<svg class="iconBook '+(i?'right':'')+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[i]+'</svg>'}
  const btn=(id,label,cl='')=>'<button type="button" id="'+id+'" class="'+cl+'">'+label+'</button>';
  const bind=(id,f)=>{if($(id))$(id).onclick=f};
  function show(title,html){
    if(modern){closeReview();$('sceneCSS').textContent=''}
    host.hidden=true;root.hidden=false;document.body.classList.add('inBook');document.body.style.overflow='auto';
    root.innerHTML='<div class="top">'+btn('homeBook','← 入口')+host.querySelector('.logo').outerHTML+(embedded?btn('exploreBook','自由研究'):'')+'</div><div class="wrapBook"><div class="meta">小学６年生　／　地域の交通を学ぶ　全６回</div><h1 tabindex="-1">'+title+'</h1>'+html+'<p class="message" id="msgBook" role="alert"></p></div>';
    bind('homeBook',()=>$('exit').click());bind('exploreBook',()=>$('explore').click());
    window.scrollTo(0,0);root.querySelector('h1').focus({preventScroll:true});
  }
  function landing(){
    clear();
    show('10年後の中間市を考えよう',
      '<p>地図や写真を見ながら、だれもが出かけやすいまちを考える授業です。</p><div class="gridBook">'+
      '<div class="tile">'+icon(0)+'<h2>新しいノート</h2><p>第１回「ふだんのお出かけ」から始めます。前のノートは上書きしません。</p>'+btn('firstBook','最初から始める　→','mainBtn')+'</div>'+
      '<div class="tile">'+icon(1)+'<h2>前のノート</h2><p>学習ファイルか、自分の端末に保存したノートを開きます。前の授業も見直せます。</p>'+btn('continueBook','続きから始める　→','mainBtn')+'</div></div>'+
      '<div class="notice"><b>みんなで使う端末では</b>　「学習ファイル」を自分の保存場所に入れて、次の授業で開こう。名前や住所は書かないでね。</div>');
    if(modern)root.querySelector('.meta').textContent+='・全26画面';
    const links=document.createElement('p');
    links.className='courseLinks';
    links.innerHTML=modern?'<a href="teacher.html" target="_blank" rel="noopener">教師用の授業案と評価基準</a>　<a href="sources.html" target="_blank" rel="noopener">資料と出典</a>　<a href="legacy.html" target="_blank" rel="noopener">旧版のノートを開く</a>':'旧版の授業です。　<a href="./index.html">新しい全26画面の授業へ</a>';
    $('msgBook').before(links);
    bind('firstBook',()=>methods(false));bind('continueBook',()=>methods(true));
  }
  function methods(resuming){
    const exists=storage(),available=crypto.subtle&&exists!==undefined;
    const local=available&&(resuming?!!exists:!exists);
    show(resuming?'前のノートを開こう':'ノートの保存方法を選ぼう',
      '<div class="gridBook"><div class="tile">'+icon(0)+'<h2>学習ファイル</h2><p>学校の共有端末や、別の端末で続けるときに使います。ブラウザーに自動保存しません。</p>'+
      (resuming?'<input type="file" accept=".json,application/json" id="loadBook" hidden>'+btn('readBook','学習ファイルを開く','mainBtn'):btn('sharedBook','自動保存なしで始める','mainBtn'))+'</div>'+
      '<div class="tile">'+icon(1)+'<h2>自分専用の端末</h2><p>このブラウザーに自動保存します。次回は同じ端末・ブラウザーと合言葉が必要です。</p>'+
      (local?btn('privateBook',resuming?'合言葉で開く':'合言葉を決めて始める','mainBtn'):'<p class="notice">'+(!available?'この環境では自動保存を使えません。':resuming?'このブラウザーに保存したノートはありません。':'保存済みのノートがあります。前のノートを開き、ファイルに保存してから端末の記録を消すと、新しく自動保存できます。')+'</p>')+'</div></div>'+btn('bookBack','← もどる'));
    if(modern&&resuming)$('msgBook').insertAdjacentHTML('beforebegin','<p>以前の授業のファイル・自動保存は <a href="legacy.html" target="_blank" rel="noopener">旧版のノート</a> から開けます。</p>');
    bind('bookBack',landing);bind('privateBook',()=>unlock(resuming));bind('sharedBook',()=>open(state.initial()));
    bind('readBook',()=>$('loadBook').click());
    if($('loadBook'))$('loadBook').onchange=async e=>{
      const f=e.target.files[0];e.target.value='';if(!f||busy)return;
      busy=true;
      try{if(f.size>(modern?131072:32768))throw Error('size');open(state.parse(await f.text()))}
      catch{if($('msgBook'))$('msgBook').textContent='このファイルは開けません。のりば設計室の学習ファイル（.json）を選んでください。'}
      finally{busy=false}
    };
  }
  function unlock(resuming){
    show(resuming?'合言葉を入れよう':'自分専用の端末に自動保存',
      '<form id="pwForm" autocomplete="off" class="panelBook"><p>自分専用の端末で使ってください。合言葉は忘れても調べられません。</p>'+
      '<label>合言葉（６文字以上）<input type="password" id="pw" minlength="6" maxlength="100" autocomplete="new-password" required></label>'+
      (resuming?'':'<label>もう一度、同じ合言葉<input type="password" id="pw2" minlength="6" maxlength="100" autocomplete="new-password" required></label>')+
      '<div class="actions"><button class="mainBtn" id="goBook">'+(resuming?'ノートを開く':'自動保存で始める')+'</button>'+btn('bookBack','もどる')+'</div></form>');
    bind('bookBack',()=>{if(!busy)methods(resuming)});
    $('pwForm').onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const pass=$('pw').value;
      if(pass.trim().length<6||(!resuming&&pass!==$('pw2').value)){$('msgBook').textContent='６文字以上の合言葉を確かめてください。';return}
      busy=true;$('goBook').disabled=true;
      try{
        const raw=storage();
        if(resuming?!raw:raw!==null)throw Error('storage');
        const item=resuming?JSON.parse(raw):{salt:fresh(16)};
        const k=await derive(pass,item.salt);
        const doc=resuming?state.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(item.iv)},k,bytes(item.data)))):state.initial();
        secret=k;salt=item.salt;prior=raw;open(doc,true);
      }catch{if($('msgBook'))$('msgBook').textContent=resuming?'ノートを開けません。合言葉と端末を確かめてください。':'自動保存を開始できません。学習ファイルをお使いください。'}
      finally{busy=false;if($('goBook'))$('goBook').disabled=false}
    };
  }
  function progress(){
    const doc=snapshot(),states=lessons.map((_,i)=>state.status(doc,i)),count=states.filter(a=>a==='完了').length;
    show('わたしの学習ノート',
      '<p>全６回のうち '+count+' 回が完了　／　最後の画面まで進み、必要な欄が埋まると「完了」になります。</p><progress max="6" value="'+count+'"></progress>'+
      '<div class="progressGrid">'+lessons.map((l,i)=>'<button id="chapter'+i+'" class="'+(n===i+1?'current':'')+'"><span class="'+(states[i]==='完了'?'done':states[i]==='未開始'?'':'started')+'">'+states[i]+'</span>第'+(i+1)+'回<strong>'+l[0]+'</strong></button>').join('')+'</div>'+
      '<div class="actions">'+btn('resumeBook','第'+n+'回「'+lessons[n-1][s+1]+'」から再開　→','mainBtn')+btn('saveBook','学習ファイルを保存','teal')+btn('pdfBook','全６回のノートをPDF保存')+'</div>'+
      '<p id="saveState" role="status"></p><p>次の授業では <b>学習ファイル（.json）</b> で続けられます。PDFは読むための記録です。ファイルには答えが入るので、自分だけが開く場所に保存しましょう。</p>'+
      '<div class="actions">'+btn('endBook','ノートを閉じる')+(secret?btn('removeBook','端末の記録を消す','danger'):'')+'</div>');
    signal();
    lessons.forEach((_,i)=>bind('chapter'+i,()=>{if(busy)return;if(n!==i+1){n=i+1;s=Math.max(0,steps[i]);scale=1}resume()}));
    bind('resumeBook',resume);
    bind('saveBook',()=>{
      const raw=serialize();download(new Blob([raw],{type:'application/json'}),'学習ファイル','json');
      last=raw;signal();$('msgBook').className='message good';$('msgBook').textContent='ファイルの保存先を確かめてください。次回は最新のファイルを開きます。';
    });
    bind('pdfBook',async()=>{
      if(busy)return;busy=true;$('pdfBook').disabled=true;
      try{const pdf=await makeLearningPDF(state.parse(serialize()));download(pdf,'わたしのまちの交通探究ノート','pdf');$('msgBook').className='message good';$('msgBook').textContent='PDFの保存先を確認してください。再開には学習ファイルを使います。'}
      catch{if($('msgBook'))$('msgBook').textContent='PDFを作れませんでした。もう一度お試しください。'}
      finally{busy=false;if($('pdfBook'))$('pdfBook').disabled=false}
    });
    bind('endBook',leave);
    bind('removeBook',()=>{
      if(pending||busy)return;
      if(!confirm('この端末の自動保存を消してノートを閉じます。学習ファイルは保存しましたか？　消すと元に戻せません。'))return;
      try{if(!prior||storage()!==prior)throw Error();localStorage.removeItem(keyName);landing()}
      catch{$('msgBook').textContent='消せませんでした。別のタブで更新されていないか確かめてください。'}
    });
  }
  function download(blob,title,ext){
    const a=document.createElement('a'),url=URL.createObjectURL(blob);
    a.download=title+'_'+new Date().toLocaleString('sv-SE').replace(/[^0-9]/g,'')+'.'+ext;
    a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),45000);
  }
  function leave(){
    if(busy||pending){alert('処理が終わるまで少し待ってください。');return false}
    if(changed()&&!confirm('保存していない変更があります。保存せずに閉じますか？　キャンセルでノートに戻れます。'))return false;
    landing();return true;
  }
  window.addEventListener('beforeunload',e=>{if(changed()){e.preventDefault();e.returnValue=true}});
  window.addEventListener('pageshow',e=>{if(e.persisted)landing()});
  bind('manage',progress);
  window.onresize=size;window.endSchoolSession=leave;
  landing();
  return {update,leave};
})();

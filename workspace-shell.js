(function(global){
  'use strict';
  const doc=global.document,config=global.NoribaWorkspaceConfig;
  let api=null,profile=null,category=null,task=null,entrance=true,ready=false,changing=false,refreshing=false,categoryOverview=false;
  const isMobile=()=>global.innerWidth<=900;
  const frames=new Map(),mapControlHomes=new Map();
  const $=id=>doc.getElementById(id),all=(s,root=doc)=>Array.from(root.querySelectorAll(s));
  const make=(tag,attrs={},text)=>{const el=doc.createElement(tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text!=null)el.textContent=text;return el;};
  function message(text,error=false,waiting=false){const node=$('nw-message');if(node){node.textContent=text||'';node.dataset.error=String(error);}const entry=$('nw-entry-status');if(entry){clearTimeout(message.timeout);entry.textContent=entrance?text||'':'';if(waiting&&entrance)global.NoribaStartup?.showBus?.(entry);if(entry.textContent&&!waiting)message.timeout=setTimeout(()=>{entry.textContent='';},9000);}if(text&&error&&isMobile()&&!entrance)setMobileTools(true);}
  function setMobileTools(open){doc.body.dataset.nwToolsOpen=String(!!open);const b=$('nw-mobile-tools-toggle');if(b)b.setAttribute('aria-expanded',String(!!open));}
  function setText(node,text){if(node&&node.textContent!==text)node.textContent=text;}
  function downloadSessions(){
    try{const snapshot=api.workspaceSessions.exportSnapshot(),blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=make('a',{href:url,download:'のりば設計室_入口別の作業.json'});doc.body.append(link);link.click();link.remove();global.setTimeout(()=>URL.revokeObjectURL(url),30000);message('入口別の作業をファイルに保存しました。追加地域を含む場合は、その地域のZIPも保存してください。');}catch(e){message(e.message,true);}
  }
  async function restoreSavedWork(){
    if(changing)return {ok:false,reason:'作業を準備しています。'};
    changing=true;$('nw-entrance').setAttribute('inert','');message('このブラウザに保存した作業を確認しています。',false,true);
    try{
      const result=await api.workspaceSessions.restorePersisted();
      if(!result.ok){message(result.reason||'保存した作業を開けませんでした。',true);return result;}
      profile=config.getProfile(result.profile);category=profile.categories[0];task=null;categoryOverview=false;
      global.NoribaRegionEntry.refresh();showContent();
      message('案内MPの指定を含む前回の作業を復元しました。対応する入口から続けられます。');
      $('nw-restore-local-work').hidden=true;return result;
    }catch(error){message(error.message,true);return {ok:false,reason:error.message};}
    finally{changing=false;$('nw-entrance').removeAttribute('inert');}
  }
// Keep the course in its own document. Close the student session before returning to the entrance.
  let classroom;
  function showCourse(push=false){
    if(!classroom){
      classroom=make('dialog',{id:'nw-classroom','aria-label':'10年後の中間市を考える 全６回'});
      const frame=make('iframe',{title:'地域の交通を学ぶ',src:'./learning/index.html?v=8.37.0'});
      const status=make('div',{role:'status'},'授業の準備をしています。');
      global.NoribaStartup?.showBus?.(status);
      const leave=make('button',{type:'button'},'入口に戻る');
      const leaveCourse=()=>frame.contentWindow?.endSchoolSession?.()!==false;
      const close=()=>{if(!leaveCourse())return;if(global.history.state?.grade6)global.history.back();else{classroom.close();global.history.replaceState(null,'','./')}};
      leave.onclick=close;
      classroom.oncancel=e=>{e.preventDefault();close()};
      frame.onload=()=>{
        if(frame.contentDocument?.getElementById('firstBook')){
          status.hidden=true;leave.hidden=true;
        }else{status.textContent='授業を開けませんでした。通信を確認し、再読み込みしてください。'}
      };
      global.addEventListener('message',e=>{
        if(e.origin!==global.location.origin||e.source!==frame.contentWindow||!classroom.open)return;
        if(e.data==='course-home')close();
        if(e.data==='course-explore'&&leaveCourse()){
          classroom.close();
          global.history.replaceState(null,'','./');
          openProfile('learning');
        }
      });
      classroom.append(frame,status,leave);doc.body.append(classroom);
      global.addEventListener('popstate',()=>{
        if(global.history.state?.grade6&&entrance)showCourse();
        else if(classroom.open){if(leaveCourse())classroom.close();else global.history.pushState({grade6:true},'','?workspace=learning');}
      });
    }
    if(!classroom.open){
      if(push)global.history.pushState({grade6:true},'','?workspace=learning');
      classroom.showModal();
    }
  }
  function createEntrance(){
    const el=make('section',{id:'nw-entrance','aria-labelledby':'nw-entrance-title'});
    const home=make('div',{id:'nw-home'});
    // Static markup only. Session data and file input stay on the existing DOM path.
    home.innerHTML=`<header><div class="nh-inner"><div class="nh-brand"><svg aria-hidden="true" viewBox="0 0 44 46"><path fill="#007d71" d="M22 45C18 41 3 30 3 19a19 19 0 0 1 38 0c0 11-15 22-19 26"/><rect x="11" y="8" width="22" height="22" rx="5" fill="#fff"/><rect x="14" y="13" width="16" height="9" rx="2" fill="#007d71"/><path stroke="#fff" stroke-width="3" stroke-linecap="round" d="M15 29v2m14-2v2"/><path stroke="#007d71" stroke-width="1.6" stroke-linecap="round" d="M19 10.7h6"/><g fill="#f2a614"><circle cx="16" cy="26" r="2"/><circle cx="28" cy="26" r="2"/></g></svg>のりば設計室</div>
<nav aria-label="入口の設定と使い方"><div class="nh-switch"><span>文字の大きさ</span><button type="button" aria-pressed="true" data-size="0">標準</button><button type="button" aria-pressed="false" data-size="1">大</button></div><a class="nh-film-link" href="./movie/" target="_blank" rel="noopener" aria-label="2分59秒でわかる のりば設計室（動画を別タブで開く）"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2.6a1 1 0 0 1 1.5-.86l9.2 5.4a1 1 0 0 1 0 1.72l-9.2 5.4A1 1 0 0 1 3 13.4Z"/></svg><span>2分59秒でわかる <span>のりば設計室</span></span></a><a class="nh-manual-link" href="./docs/manual/" target="_blank" rel="noopener" aria-label="操作マニュアルを別タブで開く">操作マニュアル ↗</a><button type="button" data-info="help"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.3c-1 1-2 1-2 2.7m0 3v.1"/></svg>使い方</button></nav></div></header>
<div class="nh-content"><section class="nh-hero">
<svg aria-hidden="true" class="nh-map" viewBox="0 0 700 400" preserveAspectRatio="none" fill="none" stroke="white" stroke-width="4"><path d="M280-20L470 450M380-20L540 400M-20 255L595 26M130 428L580 174M570 0L0 379M20 345L639 216M98 0L388 400M369 0L60 415M0 83L601 110M82 0L441 379M430-30L574 318M180-20L162 176L323 400M0 161L672 141M300 0L609 385"/><path stroke-width="13" d="M305 430L391 290L435 185L402 0M5 234L276 270L575 169M238-20L262 122L161 432"/></svg>
<svg aria-hidden="true" class="nh-routes" viewBox="0 0 240 400" preserveAspectRatio="none" fill="none"><path d="M78 -12V60Q78 78 96 78H148Q169 78 169 100V215Q169 235 149 235H126Q104 235 104 257V312Q104 333 125 333H215" stroke="#87cfc1" stroke-width="4" stroke-linecap="round" stroke-dasharray="6 9"/><g fill="#fff" stroke="#61bba9" stroke-width="4"><circle cx="78" cy="39" r="7"/><circle cx="169" cy="165" r="7"/><circle cx="104" cy="294" r="7"/></g></svg>
<div class="nh-inner">
<div class="nh-kicker">福岡県中間市から始まった取り組み</div>
<h1 id="nw-entrance-title" tabindex="-1">今の暮らしを支え、<br><b>未来のまち</b>を考える。</h1>
<div class="nh-photo" role="img" aria-label="底井野小学校横の乗り場の現地写真"><div class="nh-caption"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg>中間市　126　底井野小学校横</div></div>
<p class="nh-story">「乗り場がどこにあるか分からない」。住民の声を受け、<br>中間市の乗り場<strong>全213地点</strong>を訪ねました。現地写真と<br>公共交通のオープンデータを地図にまとめています。</p>
<div class="nh-stats"><span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg>現地調査 <b>213</b>地点</span><span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h4l2-3h4l2 3h4q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0"/></svg>写真 <b>427</b>枚</span><span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8l6 4-6 4Z"/></svg>動画 <b>259</b>本</span></div>
</div></section>
<div class="nh-inner nh-groups">
<article class="nh-kids">
<div class="nh-recommend"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>小学６年生向け・全６回</div><h2>地域の交通を学ぶ</h2>
<svg class="nh-draw" viewBox="0 0 200 151" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="#183e52" stroke-width="3"><circle cx="104" cy="76" r="68" fill="#fff4d9" stroke="none"/><path fill="#f4ca60" stroke="none" d="M14 101h170l-20 26H44Z"/><circle cx="150" cy="37" r="14" fill="#ffca53" stroke="none"/><path d="M23 71l34-25 28 21 31-24 41 27" stroke="#7ec6ae" stroke-width="8"/><path d="M46 95V55l22-15 22 15v42" fill="#fff"/><path d="M38 59l30-22 29 22" stroke-width="6" stroke="#ed9952"/><path d="M57 67h3m15 0h3M55 80h4m16 0h4"/><circle cx="68" cy="53" r="6" fill="white" stroke-width="2"/><path d="M68 49v4h3" stroke-width="1.8"/>
<path d="M15 87q45-11 78 8 32-21 79-9l-10 45q-43-9-69 6-26-14-67-5Z" fill="#f2ac3c"/><path d="M22 80q40-11 71 9 27-20 71-11l-11 44q-33-6-60 9-36-15-62-8Z" fill="#fff"/><path d="M93 89v41M44 94l29 5m-26 7 24 4m38-12 26-7m-25 18 17-4" stroke="#8fadae" stroke-width="2.5"/><path d="M93 89v41"/>
<g transform="rotate(33 149 72)"><path fill="#ffd051" d="M140 27h17v74l-8 20-9-20Z"/><path d="M140 40h17V29q0-7-9-7t-8 7Z" fill="#f28e61"/><path d="M140 48h17M140 101h17l-8 20Z" fill="#ffeed5"/><path d="M146 115h6l-3 6Z" fill="#183e52"/><path d="M149 53v41" stroke="#e99736"/></g><path d="M19 39h12m-6-6v12m153 15h10m-5-5v10" stroke="#e4a021"/></svg>
<p>10年後の中間市はどうなるかな？<br>人口の変化や地図、写真から、<br>出かけやすいまちを考えよう。</p>
<button type="button" class="nh-primary" data-nw-profile="learning"><strong>学習を始める</strong><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
</article>
<article><div class="nh-recommend"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h18q1 0 1 2v10q0 1-2 1H4q-2 0-2-1V9q0-2 1-2ZM8 7V4h8v3M2 12q10 4 20 0M12 13v3"/></svg>自治体・交通担当者におすすめ</div><h2>地域の交通を調べる・考える</h2>
<svg class="nh-draw" viewBox="0 0 200 151" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="#183e52" stroke-width="3"><circle cx="104" cy="76" r="68" fill="#e1f6ef" stroke="none"/><path d="M17 116L38 62l53 8 44-19 40 13 17 61-50-12-51 23Z" fill="#fff"/><path d="M36 95l48 12 34-15 57-14M124 58l13 56M54 65l-16 53M64 127l17-58" stroke="#addbc6" stroke-width="6"/><path d="M104 108q18-18 37-12t34 9" stroke="#e8ad33" stroke-dasharray="4 7"/><path fill="#008779" d="M158 39c0 15-21 37-21 37s-21-22-21-37a21 21 0 0 1 42 0Z"/><circle cx="137" cy="39" r="8" fill="#fff" stroke="none"/>
<g transform="translate(13 4)"><rect x="21" y="91" width="11" height="18" rx="4" fill="#213d4c"/><rect x="77" y="91" width="11" height="18" rx="4" fill="#213d4c"/><rect x="16" y="31" width="77" height="70" rx="12" fill="#ffc653"/><rect x="23" y="45" width="63" height="31" rx="4" fill="#fff"/><path d="M29 69l17-17m-6 17 17-17m9 17 13-13" stroke="#cbe8ee" stroke-width="5"/><path d="M44 38h21M16 52H9v10m84-10h7v10"/><circle cx="30" cy="88" r="5" fill="#fff"/><circle cx="78" cy="88" r="5" fill="#fff"/><path d="M47 92h15"/></g><path d="M15 19h12m-6-6v12m152 20h10m-5-5v10" stroke="#3bb89d"/></svg>
<p>写真で待つ場所を案内したり、人口や坂道を<br>もとに乗り場の配置を比べたりできます。</p>
<button type="button" class="nh-primary" data-nw-profile="nakama"><span><strong>中間市の乗り場</strong><small>確認・案内作成・配置の検証</small></span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
<div class="nh-other"><button type="button" class="nh-minor" data-nw-profile="regional"><span><strong>他地域の交通を調べる</strong><small>公開データで交通事情を確認</small></span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button><button type="button" class="nh-minor" id="nw-add-region"><span><strong>新しい地域を追加する</strong><small>データを取り込み調査や案内に活用</small></span><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button></div>
</article></div>
<p class="nh-welcome nh-inner"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M15 21v-2a5 5 0 0 0-5-5H6a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 3.3a4 4 0 0 1 0 7.4M18 14a5 5 0 0 1 5 5v2"/></svg>どなたでも、すべての機能をお試しいただけます。</p>
</div>
<footer><div class="nh-inner"><span>のりば設計室　｜　福岡県中間市「のるーと中間」</span><div style="flex-wrap:wrap;justify-content:center;row-gap:8px"><button type="button" data-info="story"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-4v.2"/></svg>開発のきっかけ</button><button type="button" data-info="source"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 6a8 3 0 1 1-16 0 8 3 0 1 1 16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0"/></svg>データの出典</button><a href="https://docs.google.com/forms/d/e/1FAIpQLSeZUkPn-92XuzEXee5GEQLonfFfVvfG-wECeSNdevJb6ucZoQ/viewform" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:5px;color:inherit;font-weight:550;white-space:nowrap" aria-label="お問い合わせ（新しいタブで開く）"><svg class="nh-i" aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m3 6 9 7 9-7"/></svg>お問い合わせ</a></div></div></footer>
<dialog aria-labelledby="nw-info-title"><h2 id="nw-info-title"></h2><p></p><a href="./SOURCE_NOTICES.html" target="_blank" rel="noopener">各資料の出典・利用条件を開く ↗</a><button>閉じる</button></dialog>`;
    for(const button of all('[data-nw-profile]',home)){
      button.onclick=()=>button.dataset.nwProfile==='learning'?showCourse(true):openProfile(button.dataset.nwProfile);
    }
    home.querySelector('#nw-add-region').onclick=()=>global.NoribaRegionEntry.show();
    const sizes=all('[data-size]',home);
    for(const button of sizes)button.onclick=()=>{
      home.classList.toggle('nh-large',button.dataset.size==='1');
      for(const option of sizes)option.setAttribute('aria-pressed',String(button===option));
    };
    const details={
      help:'どちらの入口も年齢や所属にかかわらず選べます。\n\n「学習を始める」で10年後の中間市を考える全６回の授業を開きます。最初から始めるか、保存したノートの続きから始めるかを選べます。「保存・進み具合」で学習ファイルと全６回のPDFを保存できます。自分で配置案を試すときは「自由研究」を選びます。「中間市の乗り場」では実際の写真や位置を確認し、配置案を比べられます。\n\n他のまちの交通を調べるときは「他地域の交通を調べる」、ご自身の地域の資料を取り込むときや保存した地域の作業を再開するときは「新しい地域を追加する」を選びます。\n\n作業中は「入口に戻る」から別の目的を選べます。スマホでは左上の戻るボタンで順に入口に戻れます。',
      story:'車を手放したあとも買い物や通院を続けるには、どんな案内が必要でしょうか。近所の方に話を聞くと、乗り場の場所が分かりにくいという声がありました。\n\nそこで、中間市の「のるーと中間」の乗り場全213地点を訪ね、実際にどこで待つのかを伝えるために写真を撮りました。地域の子どもたちと公共交通の担当者が同じ資料を使って、これからの交通を考えられるようにしています。',
      source:'中間市「のるーと中間」の現地調査で登録した乗り場213地点、写真427枚、動画259本（各乗り場のショート213本、地域別動画45本、LINE予約の案内1本）を掲載しています。トップの写真は126番「底井野小学校横」です。写真は撮影時の様子です。\n\n人口や地形、公共交通の資料は地域によって異なります。出典と利用条件は下記で確認できます。\n\nのりば設計室　公開版 '+api.version
    };
    const dialog=home.querySelector('dialog');
    for(const button of all('[data-info]',home))button.onclick=()=>{
      dialog.querySelector('h2').textContent=button.textContent.trim();
      dialog.querySelector('p').textContent=details[button.dataset.info];
      const infoLink=dialog.querySelector('a');infoLink.hidden=!['source','help'].includes(button.dataset.info);infoLink.href=button.dataset.info==='help'?'./docs/manual/':'./SOURCE_NOTICES.html';infoLink.textContent=button.dataset.info==='help'?'操作マニュアルを開く ↗':'各資料の出典・利用条件を開く ↗';
      dialog.showModal();
    };
    dialog.querySelector('button').onclick=()=>dialog.close();

    const saved=make('div',{class:'nw-entry-saved'});
    const localResume=make('div',{class:'nw-local-resume',id:'nw-local-resume'});
    const localRestore=make('button',{type:'button',id:'nw-restore-local-work'},'前回の作業を開く');
    localRestore.onclick=restoreSavedWork;localResume.hidden=!api.workspaceSessions.getState().hasPersisted;
    localResume.append(make('strong',{},'このブラウザに保存した作業があります'),make('p',{},'担当者が指定した案内MPと、保存時の配置案・記録を復元します。'),localRestore);

    const archive=make('details',{class:'nw-session-files'});archive.append(make('summary',{},'作業ファイルの保存・復元'));const archiveBody=make('div'),download=make('button',{type:'button'},'入口別の作業をファイルに保存');download.onclick=downloadSessions;
    const uploadLabel=make('label',{},'入口別の作業JSON '),upload=make('input',{id:'nw-session-json',type:'file',accept:'.json,application/json'});uploadLabel.append(upload);
    const projectsLabel=make('label',{},'追加地域のZIP（追加地域がある場合・複数選択可） '),projects=make('input',{id:'nw-session-projects',type:'file',accept:'.zip,application/zip',multiple:''});projectsLabel.append(projects);
    const restore=make('button',{type:'button',id:'nw-restore-sessions'},'選んだファイルから作業を復元');
    restore.onclick=async()=>{
      const file=upload.files[0];if(!file){message('入口別の作業JSONを選んでください。',true);return;}
      if(changing)return;changing=true;el.setAttribute('inert','');message('作業と地域資料を確認しています。',false,true);
      try{
        if(file.size>50000000)throw new Error('作業ファイルは50MB以内で選んでください。');
        const json=JSON.parse(await file.text()),zips=Array.from(projects.files||[]);
        const result=await api.workspaceSessions.restoreSnapshot(json,zips.length?{prepare:()=>api.municipalityImport.prepareRestoreProjects(zips)}:{});
        message(result?.ok?'入口別の作業を復元しました。追加地域は「新しい地域を追加する」から、その他は対応する入口から再開できます。':result?.reason||'復元できませんでした。',!result?.ok);
        if(result?.ok){upload.value='';projects.value='';global.NoribaRegionEntry.refresh();}
      }catch(e){message(e.message,true);}finally{changing=false;el.removeAttribute('inert');}
    };
    archiveBody.append(download,uploadLabel,projectsLabel,restore,make('p',{},'復元は新しく開いた作業開始前の画面で行います。追加地域を含む場合は、入口別JSONと必要な地域ZIPを一緒に選んでください。ZIPの配置案ではなく、JSONに保存した入口ごとの作業を復元します。以前の3つの入口のJSONも使用できます。写真・待つ範囲はそれぞれの保存ファイルを使ってください。'));archive.append(archiveBody);
    saved.append(archive,make('p',{id:'nw-entry-status',role:'status','aria-live':'polite'}));el.append(home,saved);home.querySelector(".nh-content").before(localResume);doc.body.append(el);
  }
  function createShell(){
    const main=$('planner-main');
    const sidebar=make('aside',{id:'nw-sidebar','aria-label':'作業の大項目'}),brand=make('div',{class:'nw-brand'});brand.append(make('strong',{},'のりば設計室'),make('span',{id:'nw-profile-label'}));
    const nav=make('nav',{id:'nw-categories','aria-label':'大項目'}),bottom=make('div',{class:'nw-sidebar-bottom'});
    const save=make('button',{type:'button',id:'nw-save-sessions'},'入口別の作業をまとめて保存');save.onclick=downloadSessions;
    const back=make('button',{type:'button',id:'nw-return-entrance'},'← 入口に戻る');back.onclick=showEntrance;bottom.append(save,back);sidebar.append(brand,nav,bottom);main.append(sidebar);
    const header=make('header',{id:'nw-header'}),heading=make('div',{class:'nw-heading'}),backFunctions=make('button',{id:'nw-back-functions',type:'button'},'← 機能一覧');backFunctions.onclick=()=>openCategory(category.id,{forceChooser:true});
    const mobileBack=make('button',{id:'nw-mobile-back',type:'button'},'← 入口');mobileBack.onclick=()=>task?openCategory(category.id,{forceChooser:true}):categoryOverview?showEntrance():showCategories();
    const title=$('workspace-screen-title');heading.append(mobileBack,backFunctions,title);const controls=make('div',{class:'nw-header-controls',id:'nw-mobile-controls'}),region=$('workspace-region-label');controls.append(region);
    const plan=make('details',{id:'nw-plan-controls'});plan.append(make('summary',{},'配置案・計算'));const planBody=make('div',{class:'nw-plan-controls-body'}),switcher=doc.querySelector('.workspace-scenario-switch');if(switcher)planBody.append(switcher);for(const id of ['workspace-calculate','expansion-cancel-run','workspace-pending-return'])if($(id))planBody.append($(id));plan.append(planBody);controls.append(plan);
    const display=$('workspace-display-settings');if(display)controls.append(display);
    const status=make('div',{class:'nw-work-status',id:'nw-mobile-status'});for(const id of ['workspace-save-state','workspace-calculation-state','workspace-exercise-note','workspace-navigation-status'])if($(id))status.append($(id));status.append(make('span',{id:'nw-message',role:'status','aria-live':'polite'}));
    const mobileTools=make('button',{id:'nw-mobile-tools-toggle',type:'button','aria-expanded':'false','aria-controls':'nw-mobile-controls nw-mobile-status'},'操作・状態');mobileTools.onclick=()=>setMobileTools(doc.body.dataset.nwToolsOpen!=='true');header.append(heading,mobileTools,controls,status);main.append(header);
    const categories=make('section',{id:'nw-mobile-categories','aria-label':'作業の大項目',hidden:''});main.append(categories);
    const chooser=make('section',{id:'nw-functions','aria-label':'この項目で使う機能'});main.append(chooser);
    const embedded=make('section',{id:'nw-embedded',hidden:''});main.append(embedded);
    global.NoribaStartup?.showBus?.(embedded);
    const custom=make('section',{id:'nw-custom',hidden:''});main.append(custom);
    const baseline=make('section',{id:'nw-real-baseline',hidden:''});baseline.append(make('h2',{},'登録済み213地点から比較を始める'),make('p',{},'現地資料に対応する登録位置を、配置比較の出発点にします。現在の案を保存してから開始できます。'));
    custom.append(baseline);
    const host=make('div',{id:'nw-facility-host',class:'nf-host',hidden:''});$('planner-map').parentElement.append(host);
    setText($('zoom-in'),'＋ 拡大');setText($('zoom-out'),'− 縮小');
    const learnTools=$('learning-page-map-tools');if(learnTools){const close=make('button',{id:'nw-mobile-map-close',type:'button'},'地図を広く見る');close.onclick=()=>api.workspace.setMapPanel('closed',{focus:false});learnTools.prepend(close);}
  }
  function renderCategories(){
    const host=$('nw-mobile-categories');host.replaceChildren(make('p',{class:'nw-functions-intro'},'行いたい作業を選んでください。PCと同じ機能を使えます。'));
    const grid=make('div',{class:'nw-mobile-category-list'});
    for(const c of profile.categories){const b=make('button',{type:'button','data-nw-mobile-category':c.id});b.append(make('strong',{},c.title),make('small',{},c.tasks.map(t=>t.label).slice(0,2).join(' ／ ')),make('span',{'aria-hidden':'true'},'→'));b.onclick=()=>openCategory(c.id,{forceChooser:true});grid.append(b);}
    host.append(grid);
  }
  function showCategories(){
    if(!profile)return showEntrance();const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    const nav=api.workspace.navigate('home',{audience:profile.audience,focus:false});if(!nav?.ok){message(nav?.reason,true);return nav;}
    category=null;task=null;categoryOverview=true;setMobileTools(false);updateNav();renderCategories();showContent();$('workspace-screen-title').focus({preventScroll:true});return {ok:true,profile:profile.id,screen:'categories'};
  }
  function updateNav(){
    setText($('nw-profile-label'),profile.shortTitle);const nav=$('nw-categories');nav.replaceChildren();
    profile.categories.forEach((c,i)=>{const b=make('button',{type:'button','data-nw-category':c.id,'aria-current':c.id===category?.id?'page':'false'});b.append(make('span',{class:'nw-category-number','aria-hidden':'true'},String(i+1).padStart(2,'0')),make('span',{},c.title));b.onclick=()=>openCategory(c.id);nav.append(b);});
  }
  function clearFilters(){for(const el of all('.nw-task-hidden'))el.classList.remove('nw-task-hidden');}
  function organizeMapControls(){
    const hint=$('map-mode-hint');if(hint)setText(hint,isMobile()?hint.textContent.replace('ドラッグで移動・ホイールで拡大縮小','指で移動・＋／−で拡大縮小'):hint.textContent.replace('指で移動・＋／−で拡大縮小','ドラッグで移動・ホイールで拡大縮小'));
    const options=$('em-map-display-options');if(options)for(const node of [$('em-map-reading'),doc.querySelector('.pwl-panel'),$('lg-map-caption')])if(node&&!options.contains(node))options.append(node);
    const display=$('workspace-map-display-view');
    if(options&&display){
      if(isMobile()){
        if(!mapControlHomes.has(options)){const anchor=doc.createComment('mobile-map-display-home');options.before(anchor);mapControlHomes.set(options,anchor);}
        if(options.parentElement!==display)display.append(options);
      }else{const anchor=mapControlHomes.get(options);if(anchor&&options.previousSibling!==anchor)anchor.after(options);}
    }
    if(!$('nw-map-legend')){const legend=make('p',{id:'nw-map-legend'});$('planner-map').parentElement.before(legend);}
    setText($('nw-map-legend'),profile?.id==='local'?'● 取込停留所・現地台帳の登録位置　／　選択した施設は名称付きで表示':'● 実MPの登録位置　／　選択した施設は名称付きで表示');
  }
  function isFacilitySearch(){return ready&&!entrance&&!!task?.facilities&&!api.workspace.getState().capturing;}
  function filterView(){
    clearFilters();if(!task||!task.route||task.custom)return;
    const viewport=$('workspace-viewport'),targets=task.selector?all(task.selector,viewport):[];
    if($('learning-pending')&&!$('learning-pending').hidden&&$('workspace-learning-alerts'))targets.push($('workspace-learning-alerts'));
    if(!targets.length){message('この機能の表示先を確認できません。入口に戻って開き直してください。',true);return;}
    for(const el of all('[data-workspace-page]',viewport)){
      const related=targets.some(t=>el===t||el.contains(t)||t.contains(el));if(!related)el.classList.add('nw-task-hidden');
    }
  }
  function showContent(){
    const capture=!!api.workspace.getState().capturing;
    doc.body.dataset.nwCapture=String(capture);
    if(capture){clearFilters();global.NoribaFieldTasks?.setTask(null);$('workspace-viewport').hidden=false;$('nw-functions').hidden=true;$('nw-custom').hidden=true;$('nw-embedded').hidden=true;return;}
    doc.body.dataset.nwMobile=String(isMobile());doc.body.dataset.nwCategories=String(categoryOverview);doc.body.dataset.nwEntrance=String(entrance);doc.body.dataset.nwProfile=profile?.id||'';doc.body.dataset.nwTask=task?.id||'';doc.body.dataset.nwMap=String(task?.kind==='map');doc.body.dataset.nwMapMode=task?.mapMode||'';
    $('nw-entrance').hidden=!entrance;
    $('nw-functions').hidden=entrance||!!task||categoryOverview;
    $('nw-mobile-categories').hidden=entrance||!categoryOverview;
    $('workspace-viewport').hidden=entrance||!task||!!task.href||!!task.custom;
    $('nw-embedded').hidden=entrance||!task?.href;
    $('nw-custom').hidden=entrance||!task?.custom;
    $('nw-back-functions').hidden=!task||category?.tasks.length===1;
    $('nw-plan-controls').hidden=!task||!!task.href||task.facilities||!!task.custom;
    $('nw-mobile-back').textContent=task?'← 機能':categoryOverview?'← 入口':'← 作業';
    $('nw-mobile-tools-toggle').hidden=categoryOverview||entrance;
    const fieldFrame=!!task?.href?.startsWith('field/');doc.body.dataset.nwFieldFrame=String(fieldFrame);
    if(!$('nw-field-status-note'))doc.querySelector('.nw-work-status').append(make('span',{id:'nw-field-status-note'},'写真・メモの保存状況は、下の専用画面に表示します。'));
    global.NoribaFacilities?.setActive(!entrance&&!!task?.facilities,{regionKey:profile?.id==='nakama'?'nakama':api.getRegionSummary().key});
    organizeMapControls();
    setText($('workspace-screen-title'),categoryOverview?(profile?.shortTitle+'：作業を選ぶ'):task?.label||category?.title||'作業を選ぶ');
    if(task?.href){const target=frameURL(task);for(const[href,frame]of frames)frame.hidden=href!==target;}
    for(const node of all('#nw-custom > section'))node.hidden=!(task?.custom==='real-baseline'&&node.id==='nw-real-baseline');
    filterView();
    global.NoribaFieldTasks?.setTask(!entrance?task?.fieldTask||task?.id:null);
  }
  function checkReady(){
    if(changing)return {ok:false,reason:'画面を切り替えています。'};
    const result=api.workspaceSessions?.checkReady?.();if(result&&result.ok===false)return result;
    const s=api.workspace.getState();return s.blocked?{ok:false,reason:'資料の読込が終わるまでお待ちください。'}:{ok:true};
  }
  async function openProfile(id,options={}){
    const p=config.getProfile(id);if(!ready||!p)return {ok:false,reason:'入口を確認してください。'};
    if(id==='local'&&!options.onboarding&&!api.municipalityImport.listRegions().length)return global.NoribaRegionEntry.show('local');
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    changing=true;for(const b of all('#nw-entrance button[data-nw-profile], #nw-add-region'))b.disabled=true;message('作業を準備しています。',false,true);
    try{
      const result=await api.workspaceSessions.switchProfile(id);
      if(!result?.ok){message(result?.reason||'入口を切り替えられませんでした。',true);return result||{ok:false};}
      profile=p;entrance=false;category=p.categories[0];task=null;categoryOverview=false;setMobileTools(false);changing=false;global.NoribaRegionEntry?.hide();
      updateNav();if(options.skipCategory){showContent();return {ok:true,profile:id};}const r=isMobile()?showCategories():openCategory(category.id);message('');return r;
    }catch(e){message(e.message,true);return {ok:false,reason:e.message};}
    finally{changing=false;for(const b of all('#nw-entrance button[data-nw-profile], #nw-add-region'))b.disabled=false;}
  }
  function openCategory(id,options={}){
    if(!profile)return {ok:false,reason:'入口を選んでください。'};
    const next=profile.categories.find(c=>c.id===id);if(!next)return {ok:false,reason:'項目を確認してください。'};
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    if(profile.id==='local'&&id!=='D8'&&!api.municipalityImport.listRegions().some(r=>r.key===api.getRegionSummary().key))return global.NoribaRegionEntry.show('local');
    if(next.defaultTask&&!options.forceChooser&&!isMobile())return openTask(next.defaultTask);
    // Navigate through the existing input guards before hiding the current task.
    const nav=api.workspace.navigate('home',{audience:profile.audience,focus:false});if(!nav?.ok){message(nav?.reason,true);return nav;}
    category=next;task=null;categoryOverview=false;setMobileTools(false);updateNav();const chooser=$('nw-functions');chooser.replaceChildren();
    const intro=make('p',{class:'nw-functions-intro'},'使う機能を選んでください。'),grid=make('div',{class:'nw-function-grid'});
    for(const item of category.tasks){const b=make('button',{type:'button','data-nw-task':item.id});b.append(make('span',{},item.label),make('span',{'aria-hidden':'true'},'→'));b.onclick=()=>openTask(item.id);grid.append(b);}
    chooser.append(intro,grid);showContent();$('workspace-screen-title').focus({preventScroll:true});return {ok:true,category:id};
  }
  function ensureBaseline(){
    const host=$('nw-real-baseline'),controls=doc.querySelector('.lg-comparison-controls');if(controls&&!host.contains(controls))host.append(controls);
    const banner=doc.querySelector('.lg-comparison-banner');if(banner&&!host.contains(banner))host.append(banner);
  }
  function frameURL(item){
    // Memo and transfer are two views of the same regional record store.
    // Reuse one frame so unsaved fields and the latest registrations stay in sync.
    const href=item.href?.replace(/#handoff$/,'');
    if(!href||profile?.id!=='local')return href;
    const url=new URL(href,global.location.href);url.searchParams.set('region',api.getRegionSummary().key);
    return url.href;
  }
  function showMemoView(frame){
    if(!task?.href?.startsWith('field/index.html')||frame!==frames.get(frameURL(task)))return;
    frame.title=task.label;
    const view=task.href.endsWith('#handoff')?'transfer':'capture';
    frame.contentWindow?.FieldCaptureUI?.openView?.(view);
  }
  function openTask(id){
    if(!profile)return {ok:false,reason:'入口を選んでください。'};
    const group=profile.categories.find(c=>c.tasks.some(t=>t.id===id)),next=group?.tasks.find(t=>t.id===id);if(!next)return {ok:false,reason:'機能を確認してください。'};
    if(next.custom==='region-entry')return global.NoribaRegionEntry.show('local');
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    if(profile.id==='local'&&id!=='D8-import'&&!api.municipalityImport.listRegions().some(r=>r.key===api.getRegionSummary().key))return global.NoribaRegionEntry.show('local');
    const nav=api.workspace.navigate(next.route||'home',{audience:profile.audience,focus:false});if(!nav?.ok){message(nav?.reason,true);return nav;}
    category=group;task=next;categoryOverview=false;setMobileTools(false);updateNav();message('');
    const href=frameURL(next);
    if(href&&!frames.has(href)){
      const frame=make('iframe',{'data-nw-frame':href,'data-loading':'',title:next.label,src:href,loading:'eager'});frame.addEventListener('load',()=>{
        frame.removeAttribute('data-loading');
        global.NoribaEmbeddedNavigation?.bind(frame,{shell:publicApi,profile:()=>profile?.id});
        showMemoView(frame);
      });frames.set(href,frame);$('nw-embedded').append(frame);
    }
    if(next.custom==='real-baseline')ensureBaseline();
    if(next.facilities)api.expansion.action('setMode',{mode:'inspect'});
    if(next.kind==='map')api.workspace.setMapPanel(isMobile()?'closed':next.side||'closed',{focus:false});
    showContent();
    if(href)showMemoView(frames.get(href));
    if(profile.id==='local'&&href){
      const child=frames.get(href)?.contentWindow,childApi=next.id==='D3-waiting'?child?.WaitingAreaUI:child?.FieldCaptureUI;
      if(childApi?.refreshCatalog)Promise.resolve(childApi.refreshCatalog({preserveDraft:true})).catch(error=>message('地点一覧を更新できませんでした：'+error.message,true));
    }
    if(next.kind==='map'){api.publicWaitingMap.refresh();global.dispatchEvent(new Event('resize'));if(!isMobile()){const panel=doc.querySelector('#learning-map-slot .map-panel');if(panel)panel.scrollTop=0;}}
    if(next.focus)global.setTimeout(()=>{const node=doc.querySelector(next.focus);if(node){for(let parent=node.parentElement;parent&&parent!==$('workspace-viewport');parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;node.scrollIntoView({block:'start',behavior:'auto'});}},80);
    $('workspace-screen-title').focus({preventScroll:true});return {ok:true,task:id};
  }
  function showEntrance(){
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    entrance=true;setMobileTools(false);global.NoribaRegionEntry?.hide();showContent();$('nw-entrance').scrollTop=0;$('nw-entrance-title').focus({preventScroll:true});return {ok:true};
  }
  async function openWaitingForStop(target){
    if(!['nakama','local'].includes(profile?.id))return {ok:false,reason:'乗り場の作業を選んでください。'};
    const expectedProfile=profile.id,expectedRegion=api.getRegionSummary().key;
    const result=openTask(profile.id==='nakama'?'N3-waiting':'D3-waiting');if(!result.ok)return result;
    const href=frameURL(task),frame=frames.get(href);
    for(let i=0;i<100;i++){
      if(profile.id!==expectedProfile||api.getRegionSummary().key!==expectedRegion||task?.id!==(expectedProfile==='nakama'?'N3-waiting':'D3-waiting'))return {ok:false,reason:'移動先が変更されました。'};
      const child=frame?.contentWindow?.WaitingAreaUI;
      if(child?.selectStop){const selected=await child.selectStop(target);if(selected.reason!=='not-ready'){if(!selected.ok)message(selected.reason||'地点を選び直してください。',true);return selected;}}
      await new Promise(resolve=>global.setTimeout(resolve,100));
    }
    message('地点一覧の準備に時間がかかっています。専用画面で地点を選んでください。',true);return {ok:false,reason:'not-ready'};
  }
  function onLegacyRender(){
    if(!ready||refreshing)return;refreshing=true;
    try{
      const state=api.workspace.getState();
      if(!state.capturing&&!entrance&&!changing&&task&&task.route&&state.screen!==task.route){
        const match=profile.categories.flatMap(c=>c.tasks.map(t=>({c,t}))).find(x=>x.t.route===state.screen);
        if(match){category=match.c;task=match.t;updateNav();}
      }
      showContent();
    }finally{refreshing=false;}
  }
  async function init(){
    if(ready||!config||!global.PlannerUI?.workspaceSessions)return false;
    const url=new URL(global.location.href),requested=url.searchParams.get('workspace');
    const pairs=Array.from(url.searchParams.entries()),supported=!url.hash&&(!pairs.length||pairs.length===1&&(pairs[0][0]==='workspace'||pairs[0][0]==='entry'&&pairs[0][1]==='mobile'));
    if(!(global.MobileEntry?.workspaceRequested?global.MobileEntry.workspaceRequested(url.href):supported))return true;
    api=global.PlannerUI;if(!api.workspace.getState().ready||api.workspace.getState().blocked)return false;
    createEntrance();createShell();doc.body.dataset.nwActive='true';doc.title='のりば設計室｜交通を学ぶ・調べる・案内をつくる';ready=true;
    global.NoribaRegionEntry.init({api,shell:publicApi,host:$('nw-entrance')});
    const mobile=$('mobile-entry');if(mobile?.open)mobile.close();
    profile=config.getProfile('regional');category=profile.categories[0];showContent();
    global.NoribaFacilities?.init(api,{host:$('nw-facility-host')}).catch(e=>message('施設データを読み込めませんでした：'+e.message,true));
    if(requested==='learning')showCourse();else if(config.getProfile(requested))await openProfile(requested);
    global.addEventListener('resize',()=>{if(ready){const wasMobile=doc.body.dataset.nwMobile==='true';if(wasMobile&&!isMobile()&&categoryOverview&&!entrance)openCategory(profile.categories[0].id,{forceChooser:true});else showContent();}});
    global.NoribaStartup?.complete();
    return true;
  }
  const publicApi={init,restoreSavedWork,openProfile,openCategory,openTask,openWaitingForStop,showCategories,showEntrance,onLegacyRender,isFacilitySearch,announce:message,getState:()=>({ready,profile:profile?.id||null,category:category?.id||null,task:task?.id||null,entrance,changing,mobile:isMobile(),categoryOverview})};
  Object.defineProperty(publicApi,'ready',{get:()=>ready});global.NoribaWorkspace=publicApi;
  let attempts=0;const timer=global.setInterval(()=>{attempts++;if(global.PlannerUI?.workspace?.getState().ready){init().then(done=>{if(done||attempts>1200)global.clearInterval(timer);}).catch(e=>{global.clearInterval(timer);global.NoribaStartup?.fail(e);console.error('Workspace initialization:',e);});}if(attempts>1200)global.clearInterval(timer);},100);
})(window);

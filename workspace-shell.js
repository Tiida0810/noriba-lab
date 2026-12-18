(function(global){
  'use strict';
  const doc=global.document,config=global.NoribaWorkspaceConfig;
  let api=null,profile=null,category=null,task=null,entrance=true,ready=false,changing=false,refreshing=false,categoryOverview=false;
  const isMobile=()=>global.innerWidth<=900;
  const frames=new Map(),mapControlHomes=new Map();
  const $=id=>doc.getElementById(id),all=(s,root=doc)=>Array.from(root.querySelectorAll(s));
  const make=(tag,attrs={},text)=>{const el=doc.createElement(tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text!=null)el.textContent=text;return el;};
  function message(text,error=false){const node=$('nw-message');if(node){node.textContent=text||'';node.dataset.error=String(error);}const entry=$('nw-entry-status');if(entry&&entrance)entry.textContent=text||'';if(text&&error&&isMobile()&&!entrance)setMobileTools(true);}
  function setMobileTools(open){doc.body.dataset.nwToolsOpen=String(!!open);const b=$('nw-mobile-tools-toggle');if(b)b.setAttribute('aria-expanded',String(!!open));}
  function setText(node,text){if(node&&node.textContent!==text)node.textContent=text;}
  function downloadSessions(){
    try{const snapshot=api.workspaceSessions.exportSnapshot(),blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=make('a',{href:url,download:'のりば設計室_入口別の作業.json'});doc.body.append(link);link.click();link.remove();global.setTimeout(()=>URL.revokeObjectURL(url),30000);message('入口別の作業をファイルに保存しました。追加地域を含む場合は、その地域のZIPも保存してください。');}catch(e){message(e.message,true);}
  }
  async function restoreSavedWork(){
    if(changing)return {ok:false,reason:'作業を準備しています。'};
    changing=true;$('nw-entrance').setAttribute('inert','');message('このブラウザに保存した作業を確認しています。');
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
  function createEntrance(){
    const el=make('section',{id:'nw-entrance','aria-labelledby':'nw-entrance-title'});
    const top=make('div',{class:'nw-entrance-brand'});top.append(make('strong',{},'のりば設計室'),make('span',{class:'nw-preview-label'},'公開版 '+api.version));
    const intro=make('header',{class:'nw-entrance-intro'});intro.append(make('h1',{id:'nw-entrance-title'},'今日は、何をしますか？'),make('p',{},'目的を選ぶと、その作業に必要な機能が開きます。'));
    const cards=make('div',{class:'nw-entry-cards'});
    for(const p of config.entranceProfiles){
      const card=make('article',{class:'nw-entry-card'}),number=make('span',{class:'nw-entry-number'},p.number),title=make('h2',{},p.title),description=make('p',{},p.description),list=make('ul');
      for(const example of p.examples)list.append(make('li',{},example));
      const button=make('button',{type:'button','data-nw-profile':p.id,class:'nw-primary'},p.startLabel+' →');button.onclick=()=>openProfile(p.id);card.append(number,title,description,list,button);cards.append(card);
    }
    const importCard=make('article',{class:'nw-entry-card'}),importList=make('ul');
    for(const label of ['人口・道路・停留所を取り込む','調査か乗り場作成かを選ぶ','追加した地域の作業を再開する'])importList.append(make('li',{},label));
    const importButton=make('button',{type:'button',id:'nw-add-region',class:'nw-primary'},'新しい地域を追加する →');importButton.onclick=()=>global.NoribaRegionEntry.show();
    importCard.append(make('span',{class:'nw-entry-number'},'04'),make('h2',{},'新しい地域を追加する'),make('p',{},'地域の資料を取り込み、調査や乗り場づくりに使う。保存した地域の作業も開けます。'),importList,importButton);cards.append(importCard);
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
      if(changing)return;changing=true;el.setAttribute('inert','');message('作業と地域資料を確認しています。');
      try{
        if(file.size>50000000)throw new Error('作業ファイルは50MB以内で選んでください。');
        const json=JSON.parse(await file.text()),zips=Array.from(projects.files||[]);
        const result=await api.workspaceSessions.restoreSnapshot(json,zips.length?{prepare:()=>api.municipalityImport.prepareRestoreProjects(zips)}:{});
        message(result?.ok?'入口別の作業を復元しました。追加地域は④から、その他は対応する入口から再開できます。':result?.reason||'復元できませんでした。',!result?.ok);
        if(result?.ok){upload.value='';projects.value='';global.NoribaRegionEntry.refresh();}
      }catch(e){message(e.message,true);}finally{changing=false;el.removeAttribute('inert');}
    };
    archiveBody.append(download,uploadLabel,projectsLabel,restore,make('p',{},'復元は新しく開いた作業開始前の画面で行います。追加地域を含む場合は、入口別JSONと必要な地域ZIPを一緒に選んでください。ZIPの配置案ではなく、JSONに保存した入口ごとの作業を復元します。以前の3つの入口のJSONも使用できます。写真・待つ範囲はそれぞれの保存ファイルを使ってください。'));archive.append(archiveBody);
    saved.append(archive,make('p',{id:'nw-entry-status',role:'status','aria-live':'polite'}));el.append(top,intro,localResume,cards,saved);doc.body.append(el);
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
    for(const p of config.entranceProfiles){const b=doc.querySelector('#nw-entrance button[data-nw-profile="'+p.id+'"]');setText(b,isMobile()?(p.id==='nakama'?'中間市の作業を選ぶ →':p.id==='regional'?'調査の作業を選ぶ →':'学習の作業を選ぶ →'):p.startLabel+' →');}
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
    changing=true;for(const b of all('#nw-entrance button[data-nw-profile]'))b.disabled=true;message('作業を準備しています。');
    try{
      const result=await api.workspaceSessions.switchProfile(id);
      if(!result?.ok){message(result?.reason||'入口を切り替えられませんでした。',true);return result||{ok:false};}
      profile=p;entrance=false;category=p.categories[0];task=null;categoryOverview=false;setMobileTools(false);changing=false;global.NoribaRegionEntry?.hide();
      updateNav();if(options.skipCategory){showContent();return {ok:true,profile:id};}const r=isMobile()?showCategories():openCategory(category.id);message('');return r;
    }catch(e){message(e.message,true);return {ok:false,reason:e.message};}
    finally{changing=false;for(const b of all('#nw-entrance button[data-nw-profile]'))b.disabled=false;}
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
      const frame=make('iframe',{'data-nw-frame':href,title:next.label,src:href,loading:'eager'});frame.addEventListener('load',()=>{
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
    if(next.kind==='map'){api.publicWaitingMap.refresh();global.dispatchEvent(new Event('resize'));}
    if(next.focus)global.setTimeout(()=>{const node=doc.querySelector(next.focus);if(node){for(let parent=node.parentElement;parent&&parent!==$('workspace-viewport');parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;node.scrollIntoView({block:'start',behavior:'auto'});}},80);
    $('workspace-screen-title').focus({preventScroll:true});return {ok:true,task:id};
  }
  function showEntrance(){
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    entrance=true;setMobileTools(false);global.NoribaRegionEntry?.hide();showContent();$('nw-entrance-title').setAttribute('tabindex','-1');$('nw-entrance-title').focus({preventScroll:true});return {ok:true};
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
    if(config.getProfile(requested))await openProfile(requested);
    global.addEventListener('resize',()=>{if(ready){const wasMobile=doc.body.dataset.nwMobile==='true';if(wasMobile&&!isMobile()&&categoryOverview&&!entrance)openCategory(profile.categories[0].id,{forceChooser:true});else showContent();}});
    global.NoribaStartup?.complete();
    return true;
  }
  const publicApi={init,restoreSavedWork,openProfile,openCategory,openTask,openWaitingForStop,showCategories,showEntrance,onLegacyRender,isFacilitySearch,announce:message,getState:()=>({ready,profile:profile?.id||null,category:category?.id||null,task:task?.id||null,entrance,changing,mobile:isMobile(),categoryOverview})};
  Object.defineProperty(publicApi,'ready',{get:()=>ready});global.NoribaWorkspace=publicApi;
  let attempts=0;const timer=global.setInterval(()=>{attempts++;if(global.PlannerUI?.workspace?.getState().ready){init().then(done=>{if(done||attempts>1200)global.clearInterval(timer);}).catch(e=>{global.clearInterval(timer);global.NoribaStartup?.fail(e);console.error('Workspace initialization:',e);});}if(attempts>1200)global.clearInterval(timer);},100);
})(window);

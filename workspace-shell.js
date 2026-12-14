(function(global){
  'use strict';
  const doc=global.document,config=global.NoribaWorkspaceConfig;
  let api=null,profile=null,category=null,task=null,entrance=true,ready=false,changing=false,refreshing=false;
  const frames=new Map();
  const $=id=>doc.getElementById(id),all=(s,root=doc)=>Array.from(root.querySelectorAll(s));
  const make=(tag,attrs={},text)=>{const el=doc.createElement(tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text!=null)el.textContent=text;return el;};
  function message(text,error=false){const node=$('nw-message');if(node){node.textContent=text||'';node.dataset.error=String(error);}const entry=$('nw-entry-status');if(entry&&entrance)entry.textContent=text||'';}
  function setText(node,text){if(node&&node.textContent!==text)node.textContent=text;}
  function downloadSessions(){
    try{const snapshot=api.workspaceSessions.exportSnapshot(),blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=make('a',{href:url,download:'のりば設計室_3つの入口の作業.json'});doc.body.append(link);link.click();link.remove();global.setTimeout(()=>URL.revokeObjectURL(url),30000);message('3つの入口の作業をファイルに保存しました。');}catch(e){message(e.message,true);}
  }
  function createEntrance(){
    const el=make('section',{id:'nw-entrance','aria-labelledby':'nw-entrance-title'});
    const top=make('div',{class:'nw-entrance-brand'});top.append(make('strong',{},'のりば設計室'),make('span',{class:'nw-preview-label'},'公開版 8.30.0'));
    const intro=make('header',{class:'nw-entrance-intro'});intro.append(make('h1',{id:'nw-entrance-title'},'今日は、何をしますか？'),make('p',{},'目的を選ぶと、その作業に必要な機能が開きます。'));
    const cards=make('div',{class:'nw-entry-cards'});
    for(const p of config.profiles){
      const card=make('article',{class:'nw-entry-card'}),number=make('span',{class:'nw-entry-number'},p.number),title=make('h2',{},p.title),description=make('p',{},p.description),list=make('ul');
      for(const example of p.examples)list.append(make('li',{},example));
      const button=make('button',{type:'button','data-nw-profile':p.id,class:'nw-primary'},p.startLabel+' →');button.onclick=()=>openProfile(p.id);card.append(number,title,description,list,button);cards.append(card);
    }
    const saved=make('div',{class:'nw-entry-saved'});
    const archive=make('details',{class:'nw-session-files'});archive.append(make('summary',{},'作業ファイルの保存・復元'));const archiveBody=make('div'),download=make('button',{type:'button'},'3つの入口の作業をファイルに保存');download.onclick=downloadSessions;
    const uploadLabel=make('label',{},'保存した作業ファイルを開く '),upload=make('input',{type:'file',accept:'.json,application/json'});upload.onchange=async()=>{const file=upload.files[0];if(!file)return;try{if(file.size>50000000)throw new Error('作業ファイルは50MB以内で選んでください。');const result=await api.workspaceSessions.restoreSnapshot(JSON.parse(await file.text()));message(result?.ok?'3つの入口の作業を復元しました。続ける入口を選んでください。':result?.reason||'復元できませんでした。',!result?.ok);}catch(e){message(e.message,true);}finally{upload.value='';}};uploadLabel.append(upload);archiveBody.append(download,uploadLabel,make('p',{},'復元は作業開始前の画面で行います。地域を追加した作業は、各入口の「保存・出力」から地域資料を含むZIPも保存してください。'));archive.append(archiveBody);
    saved.append(archive,make('p',{id:'nw-entry-status',role:'status','aria-live':'polite'}));el.append(top,intro,cards,saved);doc.body.append(el);
  }
  function createShell(){
    const main=$('planner-main');
    const sidebar=make('aside',{id:'nw-sidebar','aria-label':'作業の大項目'}),brand=make('div',{class:'nw-brand'});brand.append(make('strong',{},'のりば設計室'),make('span',{id:'nw-profile-label'}));
    const nav=make('nav',{id:'nw-categories','aria-label':'大項目'}),bottom=make('div',{class:'nw-sidebar-bottom'});
    const save=make('button',{type:'button',id:'nw-save-sessions'},'3つの作業をまとめて保存');save.onclick=downloadSessions;
    const back=make('button',{type:'button',id:'nw-return-entrance'},'← 入口に戻る');back.onclick=showEntrance;bottom.append(save,back);sidebar.append(brand,nav,bottom);main.append(sidebar);
    const header=make('header',{id:'nw-header'}),heading=make('div',{class:'nw-heading'}),backFunctions=make('button',{id:'nw-back-functions',type:'button'},'← 機能一覧');backFunctions.onclick=()=>openCategory(category.id,{forceChooser:true});
    const title=$('workspace-screen-title');heading.append(backFunctions,title);const controls=make('div',{class:'nw-header-controls'}),region=$('workspace-region-label');controls.append(region);
    const plan=make('details',{id:'nw-plan-controls'});plan.append(make('summary',{},'配置案・計算'));const planBody=make('div',{class:'nw-plan-controls-body'}),switcher=doc.querySelector('.workspace-scenario-switch');if(switcher)planBody.append(switcher);for(const id of ['workspace-calculate','expansion-cancel-run','workspace-pending-return'])if($(id))planBody.append($(id));plan.append(planBody);controls.append(plan);
    const display=$('workspace-display-settings');if(display)controls.append(display);
    const status=make('div',{class:'nw-work-status'});for(const id of ['workspace-save-state','workspace-calculation-state','workspace-exercise-note','workspace-navigation-status'])if($(id))status.append($(id));status.append(make('span',{id:'nw-message',role:'status','aria-live':'polite'}));header.append(heading,controls,status);main.append(header);
    const chooser=make('section',{id:'nw-functions','aria-label':'この項目で使う機能'});main.append(chooser);
    const embedded=make('section',{id:'nw-embedded',hidden:''});main.append(embedded);
    const custom=make('section',{id:'nw-custom',hidden:''});main.append(custom);
    const baseline=make('section',{id:'nw-real-baseline',hidden:''});baseline.append(make('h2',{},'登録済み213地点から比較を始める'),make('p',{},'現地資料に対応する登録位置を、配置比較の出発点にします。現在の案を保存してから開始できます。'));
    custom.append(baseline);
    const host=make('div',{id:'nw-facility-host',class:'nf-host',hidden:''});$('planner-map').parentElement.append(host);
    setText($('zoom-in'),'＋ 拡大');setText($('zoom-out'),'− 縮小');
  }
  function updateNav(){
    setText($('nw-profile-label'),profile.shortTitle);const nav=$('nw-categories');nav.replaceChildren();
    profile.categories.forEach((c,i)=>{const b=make('button',{type:'button','data-nw-category':c.id,'aria-current':c.id===category?.id?'page':'false'});b.append(make('span',{class:'nw-category-number','aria-hidden':'true'},String(i+1).padStart(2,'0')),make('span',{},c.title));b.onclick=()=>openCategory(c.id);nav.append(b);});
  }
  function clearFilters(){for(const el of all('.nw-task-hidden'))el.classList.remove('nw-task-hidden');}
  function organizeMapControls(){
    const options=$('em-map-display-options');if(options)for(const node of [$('em-map-reading'),doc.querySelector('.pwl-panel'),$('lg-map-caption')])if(node&&!options.contains(node))options.append(node);
    if(!$('nw-map-legend')){const legend=make('p',{id:'nw-map-legend'},'● 実MPの登録位置　／　選択した施設は名称付きで表示');$('planner-map').parentElement.before(legend);}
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
    doc.body.dataset.nwEntrance=String(entrance);doc.body.dataset.nwProfile=profile?.id||'';doc.body.dataset.nwTask=task?.id||'';doc.body.dataset.nwMap=String(task?.kind==='map');doc.body.dataset.nwMapMode=task?.mapMode||'';
    $('nw-entrance').hidden=!entrance;
    $('nw-functions').hidden=entrance||!!task;
    $('workspace-viewport').hidden=entrance||!task||!!task.href||!!task.custom;
    $('nw-embedded').hidden=entrance||!task?.href;
    $('nw-custom').hidden=entrance||!task?.custom;
    $('nw-back-functions').hidden=!task||category?.tasks.length===1;
    $('nw-plan-controls').hidden=!task||!!task.href||task.facilities||!!task.custom;
    global.NoribaFacilities?.setActive(!entrance&&!!task?.facilities);
    organizeMapControls();
    setText($('workspace-screen-title'),task?.label||category?.title||'作業を選ぶ');
    if(task?.href){for(const[href,frame]of frames)frame.hidden=href!==task.href;}
    for(const node of all('#nw-custom > section'))node.hidden=!(task?.custom==='real-baseline'&&node.id==='nw-real-baseline');
    filterView();
    global.NoribaFieldTasks?.setTask(!entrance?task?.id:null);
  }
  function checkReady(){
    if(changing)return {ok:false,reason:'画面を切り替えています。'};
    const result=api.workspaceSessions?.checkReady?.();if(result&&result.ok===false)return result;
    const s=api.workspace.getState();return s.blocked?{ok:false,reason:'資料の読込が終わるまでお待ちください。'}:{ok:true};
  }
  async function openProfile(id){
    const p=config.getProfile(id);if(!ready||!p)return {ok:false,reason:'入口を確認してください。'};
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    changing=true;for(const b of all('[data-nw-profile]'))b.disabled=true;message('作業を準備しています。');
    try{
      const result=await api.workspaceSessions.switchProfile(id);
      if(!result?.ok){message(result?.reason||'入口を切り替えられませんでした。',true);return result||{ok:false};}
      profile=p;entrance=false;category=p.categories[0];task=null;changing=false;
      updateNav();const r=openCategory(category.id);message('');return r;
    }catch(e){message(e.message,true);return {ok:false,reason:e.message};}
    finally{changing=false;for(const b of all('[data-nw-profile]'))b.disabled=false;}
  }
  function openCategory(id,options={}){
    if(!profile)return {ok:false,reason:'入口を選んでください。'};
    const next=profile.categories.find(c=>c.id===id);if(!next)return {ok:false,reason:'項目を確認してください。'};
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    if(next.defaultTask&&!options.forceChooser)return openTask(next.defaultTask);
    // Navigate through the existing input guards before hiding the current task.
    const nav=api.workspace.navigate('home',{audience:profile.audience,focus:false});if(!nav?.ok){message(nav?.reason,true);return nav;}
    category=next;task=null;updateNav();const chooser=$('nw-functions');chooser.replaceChildren();
    const intro=make('p',{class:'nw-functions-intro'},'使う機能を選んでください。'),grid=make('div',{class:'nw-function-grid'});
    for(const item of category.tasks){const b=make('button',{type:'button','data-nw-task':item.id});b.append(make('span',{},item.label),make('span',{'aria-hidden':'true'},'→'));b.onclick=()=>openTask(item.id);grid.append(b);}
    chooser.append(intro,grid);showContent();$('workspace-screen-title').focus({preventScroll:true});return {ok:true,category:id};
  }
  function ensureBaseline(){
    const host=$('nw-real-baseline'),controls=doc.querySelector('.lg-comparison-controls');if(controls&&!host.contains(controls))host.append(controls);
    const banner=doc.querySelector('.lg-comparison-banner');if(banner&&!host.contains(banner))host.append(banner);
  }
  function openTask(id){
    if(!profile)return {ok:false,reason:'入口を選んでください。'};
    const group=profile.categories.find(c=>c.tasks.some(t=>t.id===id)),next=group?.tasks.find(t=>t.id===id);if(!next)return {ok:false,reason:'機能を確認してください。'};
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    const nav=api.workspace.navigate(next.route||'home',{audience:profile.audience,focus:false});if(!nav?.ok){message(nav?.reason,true);return nav;}
    category=group;task=next;updateNav();message('');
    if(next.href&&!frames.has(next.href)){
      const frame=make('iframe',{'data-nw-frame':next.href,title:next.label,src:next.href,loading:'eager'});frames.set(next.href,frame);$('nw-embedded').append(frame);
    }
    if(next.custom==='real-baseline')ensureBaseline();
    if(next.facilities)api.expansion.action('setMode',{mode:'inspect'});
    if(next.kind==='map')api.workspace.setMapPanel(next.side||'closed',{focus:false});
    showContent();
    if(next.kind==='map'){api.publicWaitingMap.refresh();global.dispatchEvent(new Event('resize'));}
    if(next.focus)global.setTimeout(()=>{const node=doc.querySelector(next.focus);if(node){for(let parent=node.parentElement;parent&&parent!==$('workspace-viewport');parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;node.scrollIntoView({block:'start',behavior:'auto'});}},80);
    $('workspace-screen-title').focus({preventScroll:true});return {ok:true,task:id};
  }
  function showEntrance(){
    const guard=checkReady();if(!guard.ok){message(guard.reason,true);return guard;}
    entrance=true;showContent();$('nw-entrance-title').setAttribute('tabindex','-1');$('nw-entrance-title').focus({preventScroll:true});return {ok:true};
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
    const untouchedLink=url.hash||Array.from(url.searchParams.keys()).some(k=>k!=='workspace');
    if(untouchedLink||global.innerWidth<=900&&!requested)return true;
    api=global.PlannerUI;if(!api.workspace.getState().ready||api.workspace.getState().blocked)return false;
    createEntrance();createShell();doc.body.dataset.nwActive='true';doc.title='のりば設計室｜交通を学ぶ・調べる・案内をつくる';ready=true;
    const mobile=$('mobile-entry');if(mobile?.open)mobile.close();
    profile=config.getProfile('regional');category=profile.categories[0];showContent();
    global.NoribaFacilities?.init(api,{host:$('nw-facility-host')}).catch(e=>message('施設データを読み込めませんでした：'+e.message,true));
    if(config.getProfile(requested))await openProfile(requested);
    return true;
  }
  const publicApi={init,openProfile,openCategory,openTask,showEntrance,onLegacyRender,isFacilitySearch,getState:()=>({ready,profile:profile?.id||null,category:category?.id||null,task:task?.id||null,entrance,changing})};
  Object.defineProperty(publicApi,'ready',{get:()=>ready});global.NoribaWorkspace=publicApi;
  let attempts=0;const timer=global.setInterval(()=>{attempts++;if(global.PlannerUI?.workspace?.getState().ready){init().then(done=>{if(done||attempts>1200)global.clearInterval(timer);}).catch(e=>{global.clearInterval(timer);console.error('Workspace initialization:',e);});}if(attempts>1200)global.clearInterval(timer);},100);
})(window);

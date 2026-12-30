(function(global){
  'use strict';
  const doc=global.document,root=doc.documentElement;
  function requested(href){
    try{const url=new URL(href),pairs=Array.from(url.searchParams.entries());return !url.hash&&(!pairs.length||pairs.length===1&&(pairs[0][0]==='workspace'||pairs[0][0]==='entry'&&pairs[0][1]==='mobile'));}catch(_){return false;}
  }
  let phase=requested(global.location.href)?'pending':'inactive',failure='',slowTimer,timeoutTimer;
  const get=id=>doc.getElementById(id);
  function renderFailure(){
    if(phase!=='error'||!get('loading-panel'))return;
    get('loading-panel').hidden=false;
    get('loading-title').textContent='画面を開けませんでした';
    get('loading-message').textContent='読み込みが完了しませんでした。通信を確認し、再読み込みしてください。保存済みの作業や写真は削除していません。';
    get('loading-error-detail').hidden=false;get('loading-error-text').textContent=failure;
    get('loading-retry').hidden=false;
  }
  function fail(error){
    if(phase==='inactive'||phase==='complete')return false;
    failure=error&&error.message||String(error||'入口の準備が完了しませんでした。');phase='error';root.dataset.noribaStartup='error';
    global.clearTimeout(slowTimer);global.clearTimeout(timeoutTimer);renderFailure();return true;
  }
  function coreReady(){
    if(phase!=='pending')return;
    const dependencies=['NoribaWorkspace','NoribaWorkspaceConfig','NoribaRegionEntry'];
    const missing=dependencies.filter(name=>!global[name]);
    if(missing.length){fail(Error('入口に必要な画面部品を読み込めませんでした：'+missing.join('、')));return;}
    if(get('loading-message'))get('loading-message').textContent='目的を選ぶ入口を準備しています。';
  }
  function complete(){
    if(phase==='inactive'||phase==='complete')return;
    phase='complete';global.clearTimeout(slowTimer);global.clearTimeout(timeoutTimer);delete root.dataset.noribaStartup;
    if(get('loading-panel'))get('loading-panel').hidden=true;
    for(const id of ['loading-error-detail','loading-retry'])if(get(id))get(id).hidden=true;
    if(get('loading-error-text'))get('loading-error-text').textContent='';
  }
  // Place the decoration inside the transient status. Replacing the text clears it.
  function showBus(host){
    if(!host || host.querySelector('.noriba-pass'))return;
    const bus=doc.createElement('span');
    bus.className='noriba-pass';
    bus.setAttribute('aria-hidden','true');
    host.appendChild(bus);
  }
  const api={requested,coreReady,complete,fail,showBus,getState:()=>({phase,failure})};
  Object.defineProperty(api,'active',{get:()=>phase==='pending'||phase==='error'});global.NoribaStartup=Object.freeze(api);
  if(phase==='inactive')return;
  root.dataset.noribaStartup='pending';
  global.addEventListener('error',event=>{
    const src=event.target&&event.target.src||'';
    if(/\/(workspace-shell|workspace-config|workspace-region-entry|workspace-sessions)\.js(?:\?|$)/.test(src))fail(Error('画面部品を取得できませんでした：'+new URL(src,global.location.href).pathname.split('/').pop()));
  },true);
  doc.addEventListener('DOMContentLoaded',renderFailure,{once:true});
  slowTimer=global.setTimeout(()=>{if(phase==='pending'&&get('loading-message'))get('loading-message').textContent='読み込みに時間がかかっています。この画面のままお待ちください。';},45000);
  timeoutTimer=global.setTimeout(()=>fail(Error('画面の準備が時間内に完了しませんでした。')),120000);
})(window);

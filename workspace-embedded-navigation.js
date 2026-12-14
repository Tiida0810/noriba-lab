(function(global){
  'use strict';
  const bindings=new WeakMap();
  function resolve(href,{baseURL,documentURL,profile}){
    if(typeof href!=='string'||!href.trim()||href.trim().startsWith('#'))return null;
    let base,current,target;
    try{base=new URL('.',baseURL);current=new URL(documentURL);target=new URL(href,current);}catch(_){return null;}
    if(current.origin!==base.origin||target.origin!==base.origin)return null;
    const memo=new URL('field/index.html',base).pathname,waiting=new URL('field/waiting.html',base).pathname;
    if(![memo,waiting].includes(current.pathname))return null;
    const entries=Array.from(target.searchParams.entries());
    if(target.pathname===base.pathname||target.pathname===new URL('index.html',base).pathname){
      if(target.hash)return null;
      if(!entries.length||entries.length===1&&entries[0][0]==='entry'&&entries[0][1]==='mobile')return {kind:'entrance'};
      if(entries.length===1&&entries[0][0]==='view'&&entries[0][1]==='map'&&['nakama','local'].includes(profile))return {kind:'task',id:profile==='local'?'D1-search':'N1-search'};
      return null;
    }
    if(!['nakama','local'].includes(profile)||![memo,waiting].includes(target.pathname))return null;
    if(entries.some(([key])=>!['from','region'].includes(key))||new Set(entries.map(([key])=>key)).size!==entries.length)return null;
    // A deep link to a different region must not silently open the current one.
    if(target.searchParams.has('region')&&target.searchParams.get('region')!==current.searchParams.get('region'))return null;
    const prefix=profile==='local'?'D':'N';
    if(target.pathname===memo&&(!target.hash||target.hash==='#handoff'))return {kind:'task',id:prefix+(target.hash?'8-handoff':'2-memo')};
    if(target.pathname===waiting&&!target.hash)return {kind:'task',id:prefix+'3-waiting'};
    return null;
  }
  function bind(frame,options){
    if(!frame||!options?.shell)return {ok:false,reason:'missing-frame-or-shell'};
    let document,documentURL,baseURL;
    try{
      document=frame.contentDocument;
      documentURL=frame.contentWindow.location.href;
      baseURL=frame.ownerDocument?.baseURI||global.location.href;
      const base=new URL('.',baseURL),current=new URL(documentURL);
      if(!document?.body||base.origin!==current.origin||!['field/index.html','field/waiting.html'].some(path=>new URL(path,base).pathname===current.pathname))return {ok:false,reason:'not-an-embedded-field-page'};
    }catch(_){return {ok:false,reason:'inaccessible-frame'};}
    let binding=bindings.get(frame);
    if(binding?.document===document){binding.options=options;return {ok:true,alreadyBound:true};}
    if(binding)binding.document.removeEventListener('click',binding.listener);
    binding={document,options,listener:null};
    binding.listener=event=>{
      if(event.defaultPrevented||event.button!==undefined&&event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      const target=event.target?.closest?event.target:event.target?.parentElement;
      const link=target?.closest?.('a[href]');
      if(!link||link.hasAttribute('download'))return;
      const browsingTarget=(link.getAttribute('target')||'').toLowerCase();
      if(browsingTarget&&browsingTarget!=='_self')return;
      const route=resolve(link.getAttribute('href'),{baseURL,documentURL,profile:typeof binding.options.profile==='function'?binding.options.profile():binding.options.profile});
      if(!route)return;
      event.preventDefault();
      try{
        const shell=binding.options.shell,result=route.kind==='entrance'?shell.showEntrance():shell.openTask(route.id);
        if(result?.ok===false&&result.reason)shell.announce?.(result.reason,true);
      }catch(error){binding.options.shell.announce?.('画面を切り替えられませんでした。入力内容はこの画面に残っています。'+(error.message||''),true);}
    };
    document.body.dataset.nwEmbedded='true';
    document.addEventListener('click',binding.listener);
    bindings.set(frame,binding);
    return {ok:true,alreadyBound:false};
  }
  const api=Object.freeze({bind,resolve});
  global.NoribaEmbeddedNavigation=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

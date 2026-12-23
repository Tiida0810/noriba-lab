(function(global){
  'use strict';
  const SPECS=Object.freeze({
    'L2-field':{title:'現地の写真・動画を見る',description:'自治体や番号で絞り、地図と写真を照合します。',groups:['browse']},
    'N1-records':{title:'現地資料を一覧で確認する',description:'台帳に登録した地点を、番号・名称・写真で確認します。',groups:['browse']},
    'N2-ledger':{title:'乗り場の台帳を編集する',description:'地点を選んで編集し、「この内容を登録・更新」で台帳へ反映します。',groups:['edit','metadata']},
    'N2-intake':{title:'写真フォルダー・位置資料を取り込む',description:'同じ番号の写真と位置資料をまとめ、プレビューを確認して取り込みます。',groups:['intake','fileImport','extensionImport']},
    'N4-ledger':{title:'台帳の位置と配置案を対応させる',description:'選択中の配置案と台帳の差分を確認します。台帳への登録だけでは配置案は変わりません。',groups:['sync','filters']},
    'N6-html':{title:'写真・動画付きの地図HTMLを作る',description:'出力する地点を選び、HTMLを作成してから保存します。',groups:['html','map','filters','media']},
    'N6-photo':{title:'写真と待つ範囲の案内を作る',description:'写真の案内を保存します。待つ範囲は専用画面で写真を選んで描けます。',groups:['photo','map','filters','metadata','provided']},
    'N6-numbered':{title:'番号付き案内図を作る',description:'案内図と停留所番号を対応させ、写真を開ける地図を確認します。',groups:['schematic','map','filters','media','html']},
    'N8-ledger':{title:'現地台帳を保存・取り込む',description:'写真・動画・メモを含む現地資料を保存、またはプレビューして取り込みます。',groups:['files','capture','extensionExport']}
  });
  let current=null,panel=null,chrome=null,allToggle=null,waiting=null,observer=null,queued=false,showAll=false,extraExport=false,lastScope='';
  const marked=new Set();
  const doc=global.document;
  const one=selector=>panel&&panel.querySelector(selector);
  const id=name=>doc&&doc.getElementById(name);
  function mark(node){if(node){node.setAttribute('data-wft-hidden','true');marked.add(node);}}
  function clear(){for(const node of marked)node.removeAttribute('data-wft-hidden');marked.clear();}
  function reveal(node,tree=true){
    if(!node)return;
    if(tree)for(const child of Array.from(node.querySelectorAll('[data-wft-hidden]')))child.removeAttribute('data-wft-hidden');
    for(let item=node;item&&item!==panel;item=item.parentElement){
      item.removeAttribute('data-wft-hidden');
      if(item.tagName==='DETAILS'){const summary=Array.from(item.children).find(child=>child.tagName==='SUMMARY');if(summary)summary.removeAttribute('data-wft-hidden');}
    }
  }
  function revealSelector(selector){for(const node of Array.from(panel.querySelectorAll(selector)))reveal(node);}
  function closest(name,selector){const node=id(name);return node&&node.closest(selector);}
  function filters(){reveal(closest('fr-filter','.fr-filter-tools'));reveal(closest('fr-show-archived','label'));}
  function map(){reveal(one('.fr-map-column'));const pick=closest('fr-pick','label');mark(pick);mark(id('fr-map-pick-state'));}
  function rows(){reveal(closest('fr-rows','.table-scroll'));reveal(id('fr-list-note'));}
  function files(names){for(const name of names){const node=id(name);reveal(node&&node.tagName==='INPUT'?node.closest('label'):node);}}
  function extensionDetails(name){reveal(closest(name,'details'));}
  function group(name){
    if(name==='filters')filters();
    if(name==='map')map();
    if(name==='media')revealSelector('.fr-media-entry');
    if(name==='browse'){filters();map();rows();revealSelector('.fr-media-entry');}
    if(name==='edit'){filters();reveal(one('.fr-columns'));rows();files(['fr-new','fr-current','fr-undo']);}
    if(name==='intake'){revealSelector('#fr-photo-folder,#fr-stop-intake,#provided-field-import,.fr-capture-import');files(['fr-current','fr-undo']);}
    if(name==='fileImport')files(['fr-import','fr-template']);
    if(name==='provided')reveal(id('provided-field-import'));
    if(name==='capture')reveal(one('.fr-capture-import'));
    if(name==='sync'){reveal(one('.fr-plan-sync'));reveal(id('fsi-plan-section'));reveal(closest('fsi-city','.fsi-grid'));reveal(id('fsi-status'));}
    if(name==='html')revealSelector('.fr-map-export');
    if(name==='photo'){files(['fr-guide']);reveal(id('ef-export-guide'));}
    if(name==='schematic'){reveal(id('fr-schematic-settings'));extensionDetails('ef-schematic-use');}
    if(name==='metadata'){extensionDetails('ef-record');reveal(id('ef-export-guide'));}
    if(name==='extensionImport')extensionDetails('ef-import-file');
    if(name==='extensionExport'){for(const value of ['ef-export-summary','ef-export-package','ef-export-link'])reveal(id(value));}
    if(name==='files'){files(['fr-save','fr-import','fr-template']);reveal(id('fr-import-preview'));}
  }
  function paint(){
    queued=false;
    if(!panel||!panel.isConnected)return;
    clear();
    const profile=global.NoribaWorkspace?.getState?.().profile,regional=profile==='local',source=id('pfe-source');
    if(source){const publicOption=source.querySelector('option[value="public"]');if(publicOption)publicOption.disabled=regional;if(regional&&source.value!=='local'){source.value='local';source.dispatchEvent(new Event('change',{bubbles:true}));}}
    if(!current){lastScope='';panel.removeAttribute('data-wft-task');panel.removeAttribute('data-wft-all');if(chrome&&!chrome.hidden)chrome.hidden=true;return;}
    const region=global.PlannerUI?.getRegionSummary?.(),scope=profile+'|'+(region?.key||'')+'|'+current;
    if(scope!==lastScope&&['local','nakama'].includes(profile)&&region&&global.MPFieldRegistryUI?.setMunicipalityFilter){lastScope=scope;global.MPFieldRegistryUI.setMunicipalityFilter(region.label);const outputScope=id('fr-map-export-scope');if(outputScope&&outputScope.value!=='visible'){outputScope.value='visible';outputScope.dispatchEvent(new Event('change',{bubbles:true}));}}
    const spec=SPECS[current];panel.setAttribute('data-wft-task',current);panel.setAttribute('data-wft-all',String(showAll));
    if(chrome.hidden)chrome.hidden=false;
    const title=chrome.querySelector('.wft-title'),description=chrome.querySelector('.wft-description');
    if(title.textContent!==spec.title)title.textContent=spec.title;
    if(description.textContent!==spec.description)description.textContent=spec.description;
    const hideWaiting=current!=='N6-photo';if(waiting.hidden!==hideWaiting)waiting.hidden=hideWaiting;
    if(showAll)return;
    for(const child of Array.from(panel.children))if(child!==chrome)mark(child);
    for(const parent of [closest('fr-save','.fr-file-tools'),closest('fr-new','.fr-toolbar'),one('.fr-columns'),id('expansion-field-panel'),id('fsi-open')]){
      if(parent)for(const child of Array.from(parent.children))mark(child);
    }
    for(const value of ['fr-counts','fr-status','fr-storage'])reveal(id(value));
    for(const value of spec.groups)group(value);
    if(extraExport)group('html');
    // Pending confirmation remains reachable even if an internal legacy action opened it.
    for(const selector of ['#fr-import-preview:not([hidden])','#fr-capture-preview:not([hidden])','#fr-sync-preview:not([hidden])','#ef-import-preview:not([hidden])','dialog[open]']){
      for(const node of Array.from(panel.querySelectorAll(selector)))reveal(node);
    }
    // Keep explanatory headings with loose extension export controls.
    for(const name of ['ef-export-summary','ef-export-package','ef-export-guide']){
      const node=id(name);if(node&&!node.hasAttribute('data-wft-hidden')){
        let previous=node.previousElementSibling;
        while(previous&&['P','BUTTON','A'].includes(previous.tagName))previous=previous.previousElementSibling;
        if(previous&&/^H[2-4]$/.test(previous.tagName))reveal(previous);
      }
    }
  }
  function schedule(){if(queued)return;queued=true;(global.requestAnimationFrame||global.setTimeout)(paint);}
  function mount(){
    const next=id('field-registry-panel');if(!next||!id('fr-editor'))return false;
    if(panel===next&&chrome&&chrome.isConnected)return true;
    if(observer)observer.disconnect();clear();panel=next;
    chrome=doc.createElement('section');chrome.className='wft-task-header';chrome.setAttribute('aria-label','現地台帳の作業');
    const heading=doc.createElement('h2');heading.className='wft-title';
    const description=doc.createElement('p');description.className='wft-description';
    waiting=doc.createElement('div');waiting.className='wft-waiting';
    const link=doc.createElement('a');link.href='field/waiting.html';link.target='_blank';link.rel='noopener';link.className='button';link.textContent='写真に待つ範囲を描く';
    link.addEventListener('click',event=>{
      const shell=global.NoribaWorkspace,mode=shell&&shell.getState&&shell.getState();
      if(mode&&['local','nakama'].includes(mode.profile)&&shell.openTask){event.preventDefault();shell.openTask(mode.profile==='local'?'D3-waiting':'N3-waiting');}
    });
    const label=doc.createElement('span');label.textContent='選択中の地域の待つ範囲画面を開きます';waiting.append(link,label);
    const options=doc.createElement('details');options.className='wft-options';
    const summary=doc.createElement('summary');summary.textContent='ほかの台帳操作';
    const toggleLabel=doc.createElement('label');allToggle=doc.createElement('input');allToggle.type='checkbox';
    toggleLabel.append(allToggle,doc.createTextNode('この台帳のすべての操作を表示する'));
    const note=doc.createElement('p');note.textContent='登録・写真の取込・案内図・保存の全操作を確認できます。現地台帳は共通で、地域・サービス・番号を区別して管理します。';
    options.append(summary,toggleLabel,note);chrome.append(heading,description,waiting,options);panel.prepend(chrome);
    allToggle.addEventListener('change',()=>{showAll=allToggle.checked;paint();});
    if(typeof global.MutationObserver==='function'){
      observer=new global.MutationObserver(schedule);observer.observe(panel,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
    }
    return true;
  }
  function setTask(task){
    const value=typeof task==='string'?task:task&&task.id,next=Object.prototype.hasOwnProperty.call(SPECS,value)?value:null;
    if(next!==current){showAll=false;extraExport=false;if(allToggle)allToggle.checked=false;}
    current=next;if(!mount())return {ok:false,task:current,reason:'現地台帳の準備中です。'};
    paint();return {ok:true,task:current};
  }
  function getState(){return {task:current,ready:!!panel,showAll,extraExport};}
  if(doc)doc.addEventListener('click',event=>{
    const target=event.target&&event.target.closest&&event.target.closest('#fr-media-to-export');
    if(!target||!current)return;
    const shell=global.NoribaWorkspace,mode=shell&&shell.getState&&shell.getState();
    if(mode&&['nakama','local'].includes(mode.profile)&&shell.openTask){const result=shell.openTask(mode.profile==='local'?'D6-html':'N6-html');if(result&&result.ok)return;}
    extraExport=true;paint();
  },true);
  const api=Object.freeze({setTask,getState,refresh:paint,specs:SPECS});
  global.NoribaFieldTasks=api;global.WorkspaceFieldTasks=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

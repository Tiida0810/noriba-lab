(function(global){
  'use strict';
  const doc=global.document;
  let api,shell,panel,status,regionSelect,flow=null,notice,unsubscribe;
  const make=(tag,attrs={},text)=>{const el=doc.createElement(tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);if(text!=null)el.textContent=text;return el;};
  const button=(label,action,attrs={})=>{const b=make('button',{type:'button',...attrs},label);b.onclick=action;return b;};
  function say(text,error=false){if(status){status.textContent=text||'';status.dataset.error=String(error);}if(notice&&flow){const node=notice.querySelector('[role="status"]');node.textContent=text||'';}}
  function destination(){return panel.querySelector('input[name="nr-purpose"]:checked')?.value||'regional';}
  function imported(){return api.municipalityImport.listRegions();}
  function refresh(){
    if(!panel)return;const before=regionSelect.value;regionSelect.replaceChildren(make('option',{value:''},'追加した地域を選ぶ'));
    for(const r of imported())regionSelect.append(make('option',{value:r.key},r.label+'（停留所 '+r.stops+'件）'));
    if(imported().some(r=>r.key===before))regionSelect.value=before;
    panel.querySelector('#nr-resume').disabled=!imported().length;
    panel.querySelector('#nr-empty').hidden=!!imported().length;
  }
  function hide(){doc.body.dataset.nwRegionEntry='false';flow=null;if(notice)notice.hidden=true;}
  function show(purpose){
    const result=shell.showEntrance();if(!result.ok)return result;
    refresh();if(['regional','local'].includes(purpose))panel.querySelector('input[value="'+purpose+'"]').checked=true;
    doc.body.dataset.nwRegionEntry='true';panel.parentElement.scrollTop=0;say('');panel.querySelector('h1').focus({preventScroll:true});return {ok:true};
  }
  function setBusy(value){for(const b of panel.querySelectorAll('button,input,select'))b.disabled=value;if(!value)refresh();}
  async function start(kind){
    const purpose=destination(),key=regionSelect.value;
    if(kind==='resume'&&!key){say('再開する地域を選んでください。',true);return {ok:false};}
    const guard=api.workspaceSessions.checkReady();if(!guard.ok){say(guard.reason,true);return guard;}
    setBusy(true);
    try{
      if(api.municipalityImport.getState().phase==='applied')api.municipalityImport.cancel();
      const switched=await shell.openProfile(purpose,{onboarding:true,skipCategory:true});
      if(!switched.ok)throw Error(switched.reason||'作業を切り替えられませんでした。');
      if(kind==='resume'){
        const selected=await api.setRegion(key);if(selected===false||api.getRegionSummary().key!==key)throw Error('地域を切り替えられませんでした。現在の入力を確認してください。');
        flow=null;const next=shell.openTask(purpose==='local'?'D1-search':'T2-map');if(!next.ok)throw Error(next.reason);return next;
      }
      flow={purpose,kind,completed:false};
      const next=shell.openTask(purpose==='local'?'D8-import':'T1-import');if(!next.ok)throw Error(next.reason);
      mountNotice();
      if(kind==='zip')global.setTimeout(()=>{
        const input=doc.querySelector('#municipality-import-panel [data-mi="project-file"]');
        if(input){for(let p=input.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;input.scrollIntoView({block:'center'});input.focus();}
      },100);
      return next;
    }catch(e){say(e.message,true);shell.announce(e.message,true);return {ok:false,reason:e.message};}
    finally{setBusy(false);}
  }
  function mountNotice(){
    const host=doc.getElementById('municipality-import-panel');if(!host||!flow)return;
    if(!notice){notice=make('section',{id:'nr-import-purpose',class:'nr-import-purpose'});notice.append(make('strong'),make('p'),make('p',{role:'status','aria-live':'polite'}));}
    if(!host.contains(notice))host.prepend(notice);
    notice.hidden=false;
    notice.querySelector('strong').textContent=flow.purpose==='local'?'取込後：この地域の乗り場・案内をつくる':'取込後：この地域の交通を調べる';
    notice.querySelector('p').textContent='1 資料を選ぶ → 2 列・内容を検査 → 3 登録 → 選んだ作業へ進む。取込先はこの端末です。';
  }
  function applied(state){
    if(!flow||flow.completed||state.phase!=='applied')return;
    flow.completed=true;const target=flow,region=api.getRegionSummary();
    global.setTimeout(()=>{
      if(flow!==target||shell.getState().profile!==target.purpose||api.getRegionSummary().key!==region.key)return;
      const result=shell.openTask(target.purpose==='local'?'D1-search':'T2-map');
      if(result.ok){if(notice)notice.hidden=true;shell.announce(region.label+'を追加しました。「保存・引継ぎ」から地域と作業のZIPを保存してください。');flow=null;}
      else{say(result.reason,true);const retry=button('この地域で作業を始める',()=>{target.completed=false;applied(api.municipalityImport.getState());});notice.append(retry);}
    },150);
  }
  function init(options){
    if(panel)return;api=options.api;shell=options.shell;
    panel=make('section',{id:'nw-region-entry','aria-labelledby':'nr-title'});
    panel.append(button('← 入口に戻る',()=>shell.showEntrance(),{class:'nr-back'}),make('p',{class:'nr-kicker'},'新しい地域を追加する'),make('h1',{id:'nr-title',tabindex:'-1'},'この地域で、何をしますか？'),make('p',{class:'nr-intro'},'使い方を選んでから、地域の資料を取り込みます。中間市の作業は別に保持します。'));
    const fieldset=make('fieldset',{class:'nr-purposes'});fieldset.append(make('legend',{},'取込後の使い方'));
    for(const[id,title,description]of [['regional','この地域の交通を調べる','停留所・運行資料・人口を見て、地域の状況を確認する。'],['local','乗り場の配置・案内をつくる','「中間市の乗り場」と同じ手順で、配置検討・現地資料・案内作成を進める。']]){
      const label=make('label',{class:'nr-purpose'}),input=make('input',{type:'radio',name:'nr-purpose',value:id});input.checked=id==='regional';
      const copy=make('span');copy.append(make('strong',{},title),make('small',{},description));label.append(input,copy);fieldset.append(label);
    }
    panel.append(fieldset);
    const actions=make('div',{class:'nr-actions'});actions.append(button('新しいデータを取り込む →',()=>start('new'),{id:'nr-new',class:'nw-primary'}),button('保存した地域の作業を開く（ZIP）',()=>start('zip'),{id:'nr-open-zip'}));panel.append(actions);
    panel.append(make('p',{class:'nr-help'},'新規取込：人口CSV・道路JSON/GeoJSONが必要です。停留所座標・施設・標高・利用記録は追加できます。写真は現地台帳から別途登録します。'));
    const resume=make('section',{class:'nr-resume'});resume.append(make('h2',{},'この画面に追加済みの地域から再開'));
    regionSelect=make('select',{id:'nr-regions','aria-label':'追加済みの地域'});resume.append(regionSelect,button('選んだ使い方で開く →',()=>start('resume'),{id:'nr-resume'}),make('p',{id:'nr-empty'},'追加済みの地域はありません。保存した地域がある場合は、上のZIP再開を使ってください。'),make('p',{class:'nr-help'},'ブラウザーを閉じた後や別端末では、保存した地域ZIPから再開します。写真・待つ範囲には、それぞれの保存機能を使ってください。'));
    status=make('p',{id:'nr-status',role:'status','aria-live':'polite'});panel.append(resume,status);options.host.append(panel);
    unsubscribe=api.municipalityImport.subscribe(applied);refresh();hide();
  }
  global.NoribaRegionEntry=Object.freeze({init,show,hide,start,refresh,getState:()=>({shown:doc.body.dataset.nwRegionEntry==='true',flow:flow&&{...flow}})});
})(window);

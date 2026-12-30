(function (global) {
  'use strict';
  const MAX_BYTES = 2 * 1024 * 1024;
  let api, ui, data, active = false, loading = null, failure = '', mode = 'facilities', query = '', selectedFacilityId = '', selectedStopId = '', lastDraw, overlay, marker, focusRevision = 0;
  let requestedRegionKey = 'nakama', publicCatalog = null, localRevision = '', loadGeneration = 0, stopMarker, photoDialog, regionalPoints;
  const guidanceDrafts = new Map();
  let guidanceSaving = false;
  const rows = value => Array.isArray(value) ? value : [];
  const text = value => value == null ? '' : String(value).trim();
  const displayId = stop => text(stop && (stop.displayId || stop.id));
  const isLocal = () => !!data && data.regionKey !== 'nakama';
  const isPoint = p => !!p && typeof p.lat === 'number' && typeof p.lon === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  function filterRows(items, value) {
    const needle = String(value || '').normalize('NFKC').trim().toLocaleLowerCase('ja-JP');
    return rows(items).filter(item => !needle || [item.id, item.displayId, item.name, item.address, item.category, item.service, ...rows(item.aliases)].join(' ').normalize('NFKC').toLocaleLowerCase('ja-JP').includes(needle));
  }
  function localCatalog(region, records) {
    const key = text(region && region.key), label = text(region && region.label);
    if (!key || key === 'nakama' || !label) throw Error('追加した地域を選んでください。');
    const signature = text(region.datasetSignature || region.sourceSignature);
    const eligible = rows(records).filter(r => r && r.municipality === label && r.active!==false && !r.archived && !r.prototype && !r.planLink?.prototype && r.lifecycle !== 'archived' && (!r.planLink || r.planLink.municipalityKey === key && (!r.planLink.datasetSignature || !signature || r.planLink.datasetSignature === signature)));
    const used = new Set();
    const photos = record => [record && record.photo, ...rows(record && record.additionalPhotos)].filter(p => p && typeof p.url === 'string');
    const stops = rows(region.stops).map((s, i) => {
      const id = text(s.id || 'stop-' + i), service = text(s.service || region.service);
      const matches = eligible.filter(r => r.planLink ? r.planLink.sourceMPId === id : !!service && r.service === service && text(r.mpId) === id);
      const record = matches.length === 1 ? matches[0] : null;
      if (record) used.add(record);
      return {...s, id, displayId:id, name:text(s.name) || id, municipality:label, service:record ? record.service : service, photos:record ? photos(record) : [], record, recordMatchAmbiguous:matches.length > 1, note:record && record.notes || '', positionNote:record && record.locationReviewRequired ? '位置変更後の写真は未再確認です。' : '', origin:'imported'};
    });
    for (const r of eligible) if (!used.has(r)) {
      stops.push({id:'ledger:' + JSON.stringify([r.municipality,r.service,r.mpId]), displayId:text(r.mpId), name:r.name, municipality:r.municipality, service:r.service, lat:r.lat, lon:r.lon, address:r.address, photos:photos(r), record:r, origin:'ledger', note:r.notes, positionNote:r.locationReviewRequired ? '位置変更後の写真は未再確認です。' : ''});
    }
    return {regionKey:key, regionLabel:label, importedStopCount:rows(region.stops).length, separateLedgerCount:stops.filter(s=>s.origin==='ledger').length, facilities:rows(region.facilities).map((f,i)=>({...f,id:text(f.id || 'facility-' + i),name:text(f.name) || '名称未登録の施設'})), stops};
  }

  function mergeNakamaCatalog(bundle,region,resolveEvidence){
    const resolve=resolveEvidence||(f=>global.FacilityEntranceEvidence?.find(f)),facilities=[],byId=new Map();
    const categories={commercial:'商業',medical:'医療',public:'公共施設',park:'公園',station:'駅',transport:'駅',school:'学校'};
    for(const rawSource of [...rows(bundle.facilities),...rows(region&&region.key==='nakama'&&region.facilities)]){
      const source=global.NoribaFacilityPolicy?global.NoribaFacilityPolicy.presentFacility(rawSource,region||{key:'nakama'}):rawSource;
      if(global.NoribaFacilityPolicy&&!global.NoribaFacilityPolicy.includesFacility(source,region||{key:'nakama'}))continue;
      const evidence=resolve(source),id=text(evidence?.facilityId||source.id),aliases=[...new Set([id,source.id,...rows(evidence?.matchedCatalogIds)].filter(Boolean))];
      if(!id)continue;
      if(byId.has(id)){const f=byId.get(id);f.facilityAliases=[...new Set([...f.facilityAliases,...aliases])];continue;}
      const held=source.evaluationHold===true,f={...source,id,facilityAliases:aliases,category:categories[source.category]||source.category||'施設',lat:held?null:source.lat,lon:held?null:source.lon,pointStatus:source.pointStatus||'representative'};
      facilities.push(f);byId.set(id,f);
    }
    return {...bundle,regionKey:'nakama',regionLabel:'中間市',facilities};
  }
  function savedGuidanceStop(record,stops){return record?rows(stops).find(s=>s.id===record.stopId)||null:null;}
  function guidanceRecord(f){return f&&api.facilityGuidance?.get(f.id)||null;}
  function localToday(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
  function guidanceDraft(f){
    const key=[data.regionKey,api.expansion?.getRegion()?.datasetSignature||'',f.id].join('|'),record=guidanceRecord(f),signature=JSON.stringify(record);
    let draft=guidanceDrafts.get(key);
    if(!draft||!draft.dirty&&draft.signature!==signature){
      const saved=savedGuidanceStop(record,data.stops);
      draft={key,signature,stopId:saved?.id||'',reason:record?.reason||'',confirmedOn:record?.confirmedOn||localToday(),confirmedBy:record?.confirmedBy||'',confirmed:false,dirty:false,open:false};
      guidanceDrafts.set(key,draft);
    }
    return draft;
  }
  function previewGuidanceStop(id){
    const s=data?.stops.find(x=>x.id===id);if(!s)return;
    selectedStopId=id;syncGuideSelection();draw();
    for(const card of ui.selection.querySelectorAll('[data-nf-card]')){
      const selected=card.dataset.nfCard===id;card.classList.toggle('nf-stop-selected',selected);
      card.querySelector('[data-nf-select-stop]')?.setAttribute('aria-pressed',String(selected));
    }
    if(isPoint(s)&&!s.excludeFromNearby)focusLocation(s,isPoint(facility())?[facility()]:[]);
  }
  function editGuidance(f,s){
    const draft=guidanceDraft(f);draft.open=true;
    if(s){draft.stopId=s.id;draft.confirmed=false;draft.dirty=true;selectedStopId=s.id;}
    renderSelection();syncGuideSelection();draw();
    if(s&&isPoint(s)&&!s.excludeFromNearby)focusLocation(s,isPoint(f)?[f]:[]);
    const editor=ui.selection.querySelector('.nf-guidance-editor');
    if(editor){editor.scrollIntoView({block:'nearest'});editor.querySelector('select')?.focus({preventScroll:true});}
  }
  function renderGuidance(f){
    if(!api.facilityGuidance)return null;
    const section=element('section',{class:'nf-guidance','aria-label':'担当者が確認した案内MP'}),record=guidanceRecord(f),draft=guidanceDraft(f);
    section.append(element('h4',{},'案内に使うMP'));
    if(record){
      section.append(element('strong',{class:record.reviewRequired?'nf-guidance-review':'nf-guidance-confirmed'},record.reviewRequired?'再確認が必要':'担当者確認済み'),element('p',{class:'nf-guidance-saved'},'MP '+record.mpId+' '+(record.mpName||record.stopName||'')),note(record.reason),note('確認日 '+record.confirmedOn+(record.confirmedBy?' ／ '+record.confirmedBy:'')));
      if(record.reviewRequired&&record.reviewNote)section.append(note(record.reviewNote,true));
      const saved=savedGuidanceStop(record,data.stops);
      if(saved){section.append(button('指定したMPを地図で確認',()=>selectStop(saved.id,true),{'data-nf-saved-mp':record.mpId}));if(rows(saved.photos).length)section.append(button('指定したMPの写真を見る',()=>openPhoto(saved.id),{'data-nf-saved-photo':saved.id}));}
    }else section.append(note('担当者による案内MPは、まだ指定されていません。'));
    section.append(button(record?'指定を変更する':'案内MPを設定する',()=>editGuidance(f),{'data-nf-edit-guidance':f.id}));
    if(!draft.open)return section;
    const form=element('form',{class:'nf-guidance-editor'});
    if(isLocal()&&data.stops.some(s=>s.origin==='ledger'))form.append(note('台帳だけに追加した地点は、地域の停留所データに反映してから案内MPに指定できます。'));
    form.append(note('入口や利用条件を確認し、案内に使うMPを指定します。自動計算の最短MPは変更しません。'));
    const select=element('select',{id:'nf-guidance-stop',required:''});select.append(element('option',{value:''},'MPを選択してください'));
    for(const s of data.stops.filter(s=>!s.excludeFromNearby&&s.origin!=='ledger'&&isPoint(s)).sort((a,b)=>displayId(a).localeCompare(displayId(b),'ja',{numeric:true})))select.append(element('option',{value:s.id},'MP '+displayId(s)+' '+s.name));
    select.value=draft.stopId;
    const reason=element('textarea',{id:'nf-guidance-reason',rows:3,maxlength:500,required:'',placeholder:'例：入口脇の標柱を写真で確認'});reason.value=draft.reason;
    const date=element('input',{id:'nf-guidance-date',type:'date',required:'',max:localToday()});date.value=draft.confirmedOn;
    const person=element('input',{id:'nf-guidance-person',type:'text',maxlength:80,placeholder:'任意'});person.value=draft.confirmedBy;
    for(const [label,input] of [['案内に使うMP',select],['指定理由・確認したこと',reason],['確認日',date],['確認者（任意）',person]]){
      const field=element('label',{class:'nf-guidance-field',for:input.id},label);field.append(input);form.append(field);
    }
    const confirmation=element('input',{type:'checkbox',id:'nf-guidance-confirm',required:''});confirmation.checked=draft.confirmed;
    const confirmLabel=element('label',{class:'nf-guidance-check'});confirmLabel.append(confirmation,element('span',{},'写真・現地資料などを確認して、このMPを案内先に指定します。'));form.append(confirmLabel);
    const markDirty=()=>{draft.stopId=select.value;draft.reason=reason.value;draft.confirmedOn=date.value;draft.confirmedBy=person.value;draft.confirmed=confirmation.checked;draft.dirty=true;};
    [reason,date,person,confirmation].forEach(input=>input.addEventListener('input',markDirty));
    select.addEventListener('change',()=>{confirmation.checked=false;markDirty();previewGuidanceStop(select.value);});
    const status=element('p',{class:'nf-guidance-status',role:'status','aria-live':'polite'}),actions=element('div',{class:'nf-card-actions'});
    actions.append(button('案内MPを保存',()=>{},{type:'submit','data-nf-save-guidance':f.id}),button('編集を取り消す',()=>{guidanceDrafts.delete(draft.key);renderSelection();},{'data-nf-cancel-guidance':f.id}));
    if(record)actions.append(button('指定を解除',async()=>{
      if(guidanceSaving||!global.confirm(f.name+'の案内MP指定を解除しますか？ MPの位置・写真は残ります。'))return;
      guidanceSaving=true;for(const c of form.elements)c.disabled=true;
      try{await api.facilityGuidance.remove(f.id);guidanceDrafts.delete(draft.key);renderSelection();setStatus('案内MPの指定を解除し、このブラウザに保存しました。');}
      catch(error){status.textContent='解除できませんでした。'+error.message;status.setAttribute('role','alert');}
      finally{guidanceSaving=false;for(const c of form.elements)c.disabled=false;}
    },{'data-nf-remove-guidance':f.id}));
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(guidanceSaving||!form.reportValidity())return;
      markDirty();const selected=data.stops.find(s=>s.id===draft.stopId);if(!selected){status.textContent='MPを選び直してください。';return;}
      const regionKey=data.regionKey,facilityId=f.id;
      guidanceSaving=true;for(const c of form.elements)c.disabled=true;status.textContent='保存しています…';
      try{
        const result=await api.facilityGuidance.set({facilityId,facilityName:f.name,facilityAliases:f.facilityAliases||[f.id],stopId:selected.id,mpId:displayId(selected),stopName:selected.name,stopLat:selected.lat,stopLon:selected.lon,reason:draft.reason.trim(),confirmedOn:draft.confirmedOn,confirmedBy:draft.confirmedBy.trim(),confirmed:confirmation.checked});
        if(result?.ok===false)throw Error(result.reason||'保存できませんでした。');
        guidanceDrafts.delete(draft.key);
        if(data.regionKey===regionKey&&facility()?.id===facilityId){renderSelection();ui.selection.querySelector('.nf-guidance')?.scrollIntoView({block:'nearest'});ui.selection.querySelector('[data-nf-edit-guidance]')?.focus({preventScroll:true});}
        setStatus('案内MP '+displayId(selected)+' をこのブラウザに保存しました。次回は入口の「前回の作業を開く」から再開できます。');
      }catch(error){status.textContent='保存できませんでした。'+error.message;status.setAttribute('role','alert');}
      finally{guidanceSaving=false;for(const c of form.elements)c.disabled=false;}
    });
    form.append(actions,status,note('このブラウザに保存します。別端末へは「入口別の作業をまとめて保存」で作業ファイルを書き出してください。公開サイト全体には自動反映されません。'));
    section.append(form);return section;
  }
  function distance(a,b) {
    if (!isPoint(a) || !isPoint(b)) return null;
    const rad = Math.PI / 180, x = Math.sin((b.lat-a.lat)*rad/2), y = Math.sin((b.lon-a.lon)*rad/2);
    return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(x*x + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*y*y)));
  }
  function safePhotoURL(photo, stop) {
    if (!photo) return '';
    try { return isLocal() ? global.MPFieldRegistry && global.MPFieldRegistry.safeMediaURL(photo.url,'photo') || '' : global.LandmarkGuide.safeURL(photo.url,'photo',stop.id); } catch (_) { return ''; }
  }
  function facilitySymbol(facility) { return /学校/.test(String(facility && facility.category || '')) ? '文' : ''; }
  function focusBounds(points) {
    const usable = rows(points).filter(p => isPoint(p) && !p.excludeFromNearby);
    if (!usable.length) return null;
    const west = Math.min(...usable.map(p => p.lon)), east = Math.max(...usable.map(p => p.lon));
    const south = Math.min(...usable.map(p => p.lat)), north = Math.max(...usable.map(p => p.lat));
    const centreLat = (south + north) / 2, longitudeFactor = Math.max(.01, Math.cos(centreLat * Math.PI / 180));
    const padLat = Math.max((north - south) * .25, 160 / 111320);
    const padLon = Math.max((east - west) * .25, 160 / (111320 * longitudeFactor));
    return [Math.max(-180, west - padLon), Math.max(-90, south - padLat), Math.min(180, east + padLon), Math.min(90, north + padLat)];
  }
  function element(tag, attrs, content) {
    const node = global.document.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) node.setAttribute(name, String(value));
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function button(label, handler, attrs) {
    const node = element('button', {type: 'button', class: 'nf-button', ...attrs}, label);
    node.addEventListener('click', handler); return node;
  }
  function note(content, warning) { return element('p', {class: warning ? 'nf-note nf-warning' : 'nf-note'}, content); }
  function facility() { return data && data.facilities.find(f => f.id === selectedFacilityId); }
  function stop() { return data && data.stops.find(s => s.id === selectedStopId); }
  function setStatus(content, error) {
    if (!ui) return;
    ui.status.textContent = content || ''; ui.status.setAttribute('role', error ? 'alert' : 'status');
  }
  function syncGuideSelection() {
    if (isLocal()) return;
    if (global.LandmarkGuide && typeof global.LandmarkGuide.setMapSelection === 'function') global.LandmarkGuide.setMapSelection({facilityId: selectedFacilityId, stopId: selectedStopId});
  }
  function measuredCandidates(f) {
    if (!f || !data) return [];
    if (isLocal()) return data.stops.filter(s=>isPoint(s)&&!s.excludeFromNearby).map(s=>({id:s.id,stop:s,distanceM:distance(f,s)})).filter(s=>s.distanceM!==null).sort((a,b)=>a.distanceM-b.distanceM).slice(0,5);
    if (!global.LandmarkGuide) return [];
    const named = global.LandmarkGuide.candidates(f, data.stops);
    return named.length ? named : global.LandmarkGuide.nearby(f, data.stops, 5);
  }
  async function focusLocation(target, context) {
    if (!isPoint(target) || target.excludeFromNearby) return;
    const revision = ++focusRevision;
    try {
      if (isLocal() && api.getRegionSummary().key !== data.regionKey) throw Error('表示する地域が変わりました。施設一覧を開き直してください。');
      if (!isLocal() && api.getRegionSummary().key !== 'nakama') {
        const changed = await api.setRegion('nakama');
        if (changed === false || api.getRegionSummary().key !== 'nakama') throw Error('中間市へ切り替えられませんでした。入力中の内容を確認してください。');
      }
      if (revision !== focusRevision || !active) return;
      const bounds = focusBounds([target, ...rows(context)]);
      if (api.expansion && typeof api.expansion.action === 'function') {
        const result = await api.expansion.action('fitBounds', {bounds});
        if (result && result.ok === false) throw Error(result.reason || '地図を移動できませんでした。');
      } else if (!api.publicWaitingMap || !api.publicWaitingMap.focusReference(target.lon, target.lat)) {
        throw Error('地図を移動できませんでした。');
      }
      syncGuideSelection();
      if (api.publicWaitingMap) api.publicWaitingMap.refresh();
      setStatus('地図に「' + target.name + '」の登録位置を表示しました。');
    } catch (error) {
      if (revision === focusRevision) setStatus(error.message || '地図を移動できませんでした。', true);
    }
  }
  function updateSummary() {
    const f = facility(), s = stop();
    ui.summaryLabel.textContent = f ? f.name : s ? 'MP ' + displayId(s) + ' ' + s.name : isLocal() && !data.facilities.length ? '乗り場から探す' : '施設から探す';
    if(global.innerWidth<=900&&(f||s))ui.summaryLabel.textContent+=' ／ '+(f?'候補を見る':isLocal()?'写真を見る':'写真・動画を見る');
    ui.summary.classList.toggle('nf-has-selection', !!(f || s));
    ui.clear.hidden = !(f || s);
  }
  function selectFacility(id) {
    const f = data && data.facilities.find(item => item.id === id); if (!f) return;
    ++focusRevision; selectedFacilityId = id; selectedStopId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw();
    const selectedRow = ui.rowButtons.get(id); if (selectedRow) selectedRow.focus({preventScroll: true});
    if (isPoint(f)) focusLocation(f, measuredCandidates(f).map(item => item.stop).filter(Boolean));
    else setStatus('「' + f.name + '」は位置確認待ちです。施設の地図表示と距離計算は行いません。候補MPの写真は確認できます。');
    if(global.innerWidth<=900&&isPoint(f)){ui.panel.open=false;ui.summary.focus({preventScroll:true});}
  }
  function selectStop(id, preserveFacility) {
    const s = data && data.stops.find(item => item.id === id); if (!s) return;
    ++focusRevision; selectedStopId = id; if (!preserveFacility) selectedFacilityId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw();
    const selectedRow = ui.rowButtons.get(id); if (selectedRow) selectedRow.focus({preventScroll: true});
    if (isPoint(s) && !s.excludeFromNearby) focusLocation(s, preserveFacility && isPoint(facility()) ? [facility()] : []);
    else setStatus('このMPは位置の確認が必要です。現地写真を確認してください。');
  }
  function clearSelection() {
    ++focusRevision; selectedFacilityId = ''; selectedStopId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw(); setStatus('施設・MPの選択を解除しました。');
  }
  async function openPhoto(id, trigger) {
    if (isLocal()) {
      const s = data.stops.find(item=>item.id===id); if (!s) return;
      if (!photoDialog) {
        photoDialog = element('dialog',{class:'nf-photo-dialog','aria-label':'登録済みの現地写真'});
        global.document.body.append(photoDialog);
      }
      photoDialog.replaceChildren();
      const close = button('閉じる',()=>{photoDialog.close();if(trigger)trigger.focus();},{class:'nf-button nf-dialog-close'});
      photoDialog.append(close,element('h2',{},'MP ' + displayId(s) + ' ' + s.name),note(data.regionLabel + ' ／ ' + (s.service || 'サービス未登録')));
      if(global.NoribaWorkspace?.openWaitingForStop)photoDialog.append(button('この乗り場の待つ範囲を作る',()=>{photoDialog.close();return openWaiting(s);},{'data-nf-waiting':displayId(s)}));
      if(s.positionNote)photoDialog.append(note(s.positionNote,true));
      photoDialog.append(note('台帳に登録された写真です。撮影時点の状況であり、現在の乗降可否・安全性を示すものではありません。'));
      let count=0;
      rows(s.photos).forEach((p,index)=>{const url=safePhotoURL(p,s);if(!url)return;count++;const figure=element('figure'),image=element('img',{src:url,alt:s.name+'の登録写真 '+(index+1),loading:'lazy',referrerpolicy:'no-referrer'}),caption=element('figcaption',{},'写真 '+(index+1)+(p.name?' ／ '+p.name:''));image.addEventListener('error',()=>{image.hidden=true;caption.textContent+='（画像を読み込めませんでした）';},{once:true});figure.append(image,caption);photoDialog.append(figure);});
      if(!count)photoDialog.append(note('この乗り場に対応する写真は台帳にありません。現地資料の登録・更新から追加できます。'));
      if(typeof photoDialog.showModal==='function')photoDialog.showModal();else photoDialog.setAttribute('open','');
      return;
    }
    if (!global.LandmarkGuide) { setStatus('写真表示を準備できませんでした。ページを読み込み直してください。', true); return; }
    try {
      let ready = await global.LandmarkGuide.init(api);
      if (!ready) ready = await global.LandmarkGuide.refresh();
      if (!ready) throw Error('写真の公開データを読み込めませんでした。');
      global.LandmarkGuide.showStop(id, trigger);
    } catch (error) { setStatus(error.message || '写真を表示できませんでした。', true); }
  }
  function openWaiting(s){
    return global.NoribaWorkspace.openWaitingForStop({mpId:displayId(s),municipality:s.municipality||data.regionLabel,service:s.service||''}).catch(error=>setStatus(error.message,true));
  }
  function stopCard(item, candidate) {
    const s = item.stop, card = element('article', {class: 'nf-stop-card', 'data-nf-card': item.id});
    if (s && selectedStopId === s.id) card.classList.add('nf-stop-selected');
    const title=element('h4');
    if(s&&candidate)title.append(button('MP '+displayId(s)+' '+s.name,()=>selectStop(s.id,true),{'data-nf-select-stop':s.id,'aria-pressed':String(selectedStopId===s.id),class:'nf-button nf-candidate-select'}));
    else title.textContent='MP '+(s?displayId(s):item.id)+(s?' '+s.name:'');
    card.append(title);
    if (!s) { card.append(note('公開台帳に未収録です。写真・距離は表示できません。', true)); return card; }
    if (candidate) card.append(note('施設代表点からの直線距離 ' + (item.distanceM == null ? '未算出' : Math.round(item.distanceM).toLocaleString('ja-JP') + ' m')));
    if (!isLocal() && Number.isFinite(s.elevationM)) card.append(element('p', {class:'nf-note nf-stop-elevation', title:s.elevationBasis || '登録座標の地形データによる参考標高。現地測量値ではありません。'}, '標高 ' + s.elevationM.toFixed(1) + ' m（地理院 ' + (s.elevationSource || 'DEM') + (s.elevationAcquisitionMethod === 'gsi_coordinate_lookup' ? '・座標照会' : '・原資料') + '）'));
    if (s.excludeFromNearby || s.positionNote) card.append(note(s.positionNote || s.note || '位置の再確認が必要です。', true));
    if (isLocal()) {
      card.append(note((s.origin==='ledger' ? '現地台帳' : '取り込んだ停留所') + ' ／ ' + (s.service || 'サービス未登録')));
      card.append(note(s.record && s.record.planLink ? '配置検討の記録です。現行の運行地点とは限りません。' : '運行・入口・待つ場所は、元資料と現地で確認してください。'));
      if(s.recordMatchAmbiguous)card.append(note('同じ番号の台帳候補が複数あるため、写真を自動対応させていません。サービス名付きの台帳行を選んでください。',true));
      if(s.origin==='imported'&&!s.service&&!s.record)card.append(note('サービスの対応が不明なため、同じ番号の台帳写真は自動で結び付けません。サービス名付きの台帳行から確認できます。'));
    }
    const photo = rows(s.photos)[0], photoURL = safePhotoURL(photo, s);
    if (photoURL) {
      const image = element('img', {class: 'nf-photo-preview', src: photoURL, alt: 'MP ' + s.id + ' ' + s.name + 'の現地写真', loading: 'lazy'});
      image.addEventListener('error', () => { image.hidden = true; }, {once: true});
      card.append(image);
    }
    const actions = element('div', {class: 'nf-card-actions'});
    const photos = button('写真 ' + rows(s.photos).length + (isLocal() || !rows(s.videos).length ? '枚を見る' : '枚・動画を見る'), () => openPhoto(s.id, photos), {'data-nf-photo': s.id});
    if (rows(s.photos).length || !isLocal()) actions.append(photos);
    else card.append(note('対応する登録写真はありません。現地資料の登録・更新から追加できます。'));
    if (isPoint(s) && !s.excludeFromNearby) actions.append(button('地図で見る', () => selectStop(s.id, !!facility()), {'data-nf-locate-stop': s.id}));
    if(candidate&&!s.excludeFromNearby&&s.origin!=='ledger'&&isPoint(s)&&api.facilityGuidance)actions.append(button('このMPを案内先に設定',()=>editGuidance(facility(),s),{'data-nf-assign-stop':s.id}));
    if(global.NoribaWorkspace?.openWaitingForStop)actions.append(button('待つ範囲を作る',()=>openWaiting(s),{'data-nf-waiting':displayId(s)}));
    card.append(actions); return card;
  }
  function renderSelection() {
    if (!ui) return;
    ui.selection.replaceChildren();
    const f = facility(), s = stop();
    if (!f && !s) { ui.selection.append(note(isLocal() && !data.facilities.length ? '施設は未登録です。乗り場一覧から位置と登録写真を確認できます。施設を加える場合は地域データの取込で施設データを指定してください。' : '一覧で施設を選ぶと、地図と周辺MPの写真を確認できます。')); return; }
    if (!f && s) {
      ui.selection.append(element('h3', {}, '選択中のMP'), stopCard({id: s.id, stop: s}, false));
      return;
    }
    ui.selection.append(element('h3', {}, f.name), note(f.address || '住所未収録'));
    if (!isPoint(f)) ui.selection.append(note('施設の位置確認待ち。施設マーカーと距離順は表示しません。', true));
    else ui.selection.append(note(f.pointStatus === 'entrance-confirmed' ? '確認済み入口の位置' : '施設代表点。入口・校門の位置は未確認です。'));
    const entranceEvidence=!isLocal()&&global.FacilityEntranceEvidence&&global.FacilityEntranceEvidence.find(f);
    if(entranceEvidence){
      const evidence=element('div',{class:'nf-entrance-evidence'});
      evidence.append(element('strong',{},'入口と乗り場の写真照合'),note(entranceEvidence.summary),note(entranceEvidence.finding));
      evidence.append(element('a',{href:'./docs/facility-entrance-review.html#'+encodeURIComponent(entranceEvidence.facilityId),target:'_blank',rel:'noopener'},'写真・公式資料の確認結果を見る'));
      ui.selection.append(evidence);
    }
    const guidance=renderGuidance(f);if(guidance)ui.selection.append(guidance);
    if (f.note) ui.selection.append(note(f.note, true));
    const named = !isLocal() && rows(f.candidateMpIds).length > 0, choices = measuredCandidates(f);
    ui.selection.append(element('h4', {class: 'nf-candidate-heading'}, named ? '周辺MPの確認候補' : '直線距離が近いMP'));
    ui.selection.append(note(named ? '事前調査の候補です。入口からの最寄りを確定した一覧ではありません。' : '位置を比較できる登録済みMPを直線距離順に表示します。'));
    if (!choices.length) ui.selection.append(note('位置を確認できる候補MPはありません。'));
    for (const item of choices) ui.selection.append(stopCard(item, true));
    ui.selection.append(note('直線距離は徒歩経路・歩行時間を表しません。写真は撮影時点の状況です。'));
  }
  function renderList() {
    if (!ui) return;
    const items = data ? mode === 'facilities' ? data.facilities : data.stops : [];
    const shown = filterRows(items, query);
    ui.list.replaceChildren(); ui.rowButtons = new Map();
    ui.count.textContent = data ? shown.length + '件表示 / ' + items.length + (mode === 'facilities' ? '施設（座標あり ' + data.facilities.filter(isPoint).length + '件）' : '地点') : '';
    for (const item of shown) {
      const selected = mode === 'facilities' ? item.id === selectedFacilityId : item.id === selectedStopId;
      const row = element('li'), attrs = {class: 'nf-list-button', 'aria-pressed': selected};
      attrs[mode === 'facilities' ? 'data-nf-facility' : 'data-nf-stop'] = item.id;
      const action = button('', () => mode === 'facilities' ? selectFacility(item.id) : selectStop(item.id, false), attrs);
      if (mode === 'facilities' && facilitySymbol(item)) action.append(element('span', {class: 'nf-list-symbol', 'aria-hidden': 'true'}, facilitySymbol(item)));
      const label = element('span', {class: 'nf-list-label'}, (mode === 'stops' ? 'MP ' + displayId(item) + ' ' : '') + item.name);
      label.append(element('small', {}, mode === 'facilities' ? (item.category || '施設') + (isPoint(item) ? '' : ' / 位置確認待ち') : (isLocal() ? (item.origin==='ledger'?'台帳：':'取込：') + (item.service || 'サービス未登録') + ' ／ ' : '') + '写真 ' + rows(item.photos).length + '枚'));
      action.append(label); if (selected) action.append(element('span', {class: 'nf-selected-badge'}, '選択中'));
      ui.rowButtons.set(item.id, action); row.append(action); ui.list.append(row);
    }
    if (data && !shown.length) ui.list.append(element('li', {class: 'nf-no-result'}, !items.length ? mode==='facilities' ? '施設はまだ登録されていません。乗り場一覧から探せます。' : '乗り場はまだ登録されていません。「配置案の作成」で候補を追加するか、「現地資料の登録・更新」で台帳を登録してください。' : '一致するものがありません。短い名前やMP番号でも検索できます。'));
  }
  function changeMode(next) {
    mode = next; query = ''; ui.search.value = '';
    ui.search.placeholder = mode === 'facilities' ? '施設名・住所・旧名' : 'MP番号・乗り場名';
    ui.searchLabel.textContent = mode === 'facilities' ? '施設を検索' : 'MPを検索';
    ui.modeFacilities.setAttribute('aria-pressed', mode === 'facilities');
    ui.modeStops.setAttribute('aria-pressed', mode === 'stops');
    renderList(); ui.search.focus();
  }
  function draw(context) {
    if (context) lastDraw = context;
    if (!ui || !lastDraw) return;
    const canvas = global.document.getElementById('planner-map');
    if (!canvas || !canvas.parentElement) return;
    if (!overlay) {
      overlay = element('div', {class: 'nf-map-overlay', 'aria-label': '選択した施設'});
      marker = button('', () => { ui.panel.open = true; ui.selection.scrollIntoView({block: 'nearest'}); ui.selection.focus({preventScroll: true}); }, {class: 'nf-facility-marker'});
      stopMarker = button('', () => { ui.panel.open = true; ui.selection.scrollIntoView({block:'nearest'}); }, {class:'nf-facility-marker nf-selected-stop-marker'});
      regionalPoints=element('div',{class:'nf-regional-points'});
      overlay.append(regionalPoints, marker, stopMarker); canvas.parentElement.append(overlay);
    }
    const f = facility(), {map, xy, region} = lastDraw;
    if(ui&&ui.host)ui.host.style.setProperty('--nf-map-height',canvas.getBoundingClientRect().height+'px');
    const view=lastDraw.search||{facilities:true,stops:true};
    const selected = view.stops && isLocal() && stop();
    const all=view.facilities && view.allFacilities;
    overlay.hidden = !active || !data || !region || region.key !== (data.regionKey || 'nakama') || !all && !(view.facilities && isPoint(f)) && !isPoint(selected) && !(view.stops && isLocal() && data.stops.some(isPoint));
    if (overlay.hidden) return;
    const box = canvas.getBoundingClientRect(), parent = canvas.parentElement.getBoundingClientRect();
    Object.assign(overlay.style, {left: box.left - parent.left - canvas.parentElement.clientLeft + 'px', top: box.top - parent.top - canvas.parentElement.clientTop + 'px', width: box.width + 'px', height: box.height + 'px'});
    regionalPoints.replaceChildren();
    if(view.stops&&isLocal())for(const s of data.stops){
      if(!isPoint(s)||s.excludeFromNearby)continue;
      const pos=xy(s);if(!Array.isArray(pos)||!pos.every(Number.isFinite)||pos[0]<0||pos[1]<0||pos[0]>map.width||pos[1]>map.height)continue;
      const label='MP '+displayId(s)+' '+s.name+(s.service?' ／ '+s.service:'');
      const dot=button('',()=>{selectStop(s.id,!!facility());ui.panel.open=true;},{class:'nf-regional-stop'+(s.id===selectedStopId?' nf-regional-stop-selected':''),'data-nf-map-stop':s.id,'aria-label':label,title:label});
      dot.style.left=pos[0]*box.width/map.width+'px';dot.style.top=pos[1]*box.height/map.height+'px';if(view.labels){dot.classList.add('search-number');dot.textContent=displayId(s);}
      regionalPoints.append(dot);
    }
    stopMarker.hidden = !isPoint(selected) || selected.excludeFromNearby;
    if(!stopMarker.hidden){const pos=xy(selected);stopMarker.hidden=!Array.isArray(pos)||!pos.every(Number.isFinite)||pos[0]<0||pos[1]<0||pos[0]>map.width||pos[1]>map.height;if(!stopMarker.hidden){stopMarker.textContent='選択中 MP '+displayId(selected)+' '+selected.name;stopMarker.style.left=pos[0]*box.width/map.width+'px';stopMarker.style.top=pos[1]*box.height/map.height+'px';}}
    if(all)for(const item of data.facilities){
      if(!isPoint(item)||item===f)continue;
      const pos=xy(item);if(!Array.isArray(pos)||!pos.every(Number.isFinite)||pos[0]<0||pos[1]<0||pos[0]>map.width||pos[1]>map.height)continue;
      const pin=button(facilitySymbol(item)||'◆',()=>{ui.panel.open=true;selectFacility(item.id);},{class:'nf-overview-pin','aria-label':'施設 '+item.name,title:item.name});
      pin.style.left=pos[0]*box.width/map.width+'px';pin.style.top=pos[1]*box.height/map.height+'px';regionalPoints.append(pin);
    }
    marker.hidden = !view.facilities || !isPoint(f);
    if(marker.hidden) return;
    const position = xy(f);
    marker.hidden = !Array.isArray(position) || !position.every(Number.isFinite) || map.width <= 0 || map.height <= 0 || position[0] < 0 || position[1] < 0 || position[0] > map.width || position[1] > map.height;
    if (marker.hidden) return;
    marker.replaceChildren();
    if (facilitySymbol(f)) marker.append(element('span', {class: 'nf-marker-symbol', 'aria-hidden': 'true'}, facilitySymbol(f)));
    marker.append(element('span', {}, f.name+(f.pointStatus==='entrance-confirmed'?'（入口）':'（施設代表点）'))); marker.setAttribute('aria-label', '選択中の施設 ' + f.name + '。一覧と周辺MPを開く');
    marker.style.left = position[0] * box.width / map.width + 'px'; marker.style.top = position[1] * box.height / map.height + 'px';
  }
  async function showGuidance(facilityId,mpId){
    const shell=global.NoribaWorkspace;
    const result=shell?.openTask(shell.getState().profile==='local'?'D1-search':'N1-search');
    if(!result?.ok)return result||{ok:false,reason:'施設の画面を開けませんでした。'};
    if(!data&&!await reload())return {ok:false,reason:failure||'施設を読み込めませんでした。'};
    const f=data.facilities.find(f=>f.id===facilityId||rows(f.facilityAliases).includes(facilityId));
    const record=api.facilityGuidance?.get(facilityId),targetId=record?.mpId===mpId?record.stopId:mpId;
    const s=data.stops.find(s=>s.id===targetId);
    if(!f||!s)return {ok:false,reason:'施設またはMPの現在の登録を確認できません。'};
    selectFacility(f.id);selectStop(s.id,true);ui.panel.open=true;
    ui.selection.scrollIntoView({block:'nearest'});return {ok:true};
  }
  function setActive(value, options = {}) {
    active = !!value;
    if (ui) ui.host.hidden = !active;
    if (active && options.regionKey && requestedRegionKey !== options.regionKey) {
      requestedRegionKey = options.regionKey; ++focusRevision; selectedFacilityId = ''; selectedStopId = ''; query = ''; localRevision = ''; data = null;
      if(ui){ui.search.value='';reload();}
    } else if(active && requestedRegionKey !== 'nakama' && ui) refreshLocalCatalog();
    else if(active && ui && !data)reload();
    if(active&&data&&requestedRegionKey==='nakama'&&publicCatalog){
      const merged=mergeNakamaCatalog(publicCatalog,api.expansion?.getRegion());
      if(merged.facilities.map(f=>f.id).join('|')!==data.facilities.map(f=>f.id).join('|')){
        data=merged;renderList();renderSelection();
      }
    }
    if (active && data) syncGuideSelection();
    if (!active && overlay) overlay.hidden = true;
    if(!active && photoDialog && photoDialog.open)photoDialog.close();
    draw();
    return active;
  }
  function refreshLocalCatalog(force) {
    const region = api.expansion && typeof api.expansion.getRegion === 'function' && api.expansion.getRegion();
    if(!region || region.key !== requestedRegionKey) {data=null;renderList();renderSelection();setStatus('選択地域の資料を読み込んでから一覧を開いてください。',true);return false;}
    const status = api.fieldRegistry && api.fieldRegistry.getStatus ? api.fieldRegistry.getStatus() : {};
    const revision = region.key + '|' + (status.revision == null ? '' : status.revision) + '|' + rows(region.stops).length + '|' + rows(region.facilities).length;
    if(!force && data && localRevision===revision)return true;
    const registry = api.fieldRegistry && api.fieldRegistry.getState ? api.fieldRegistry.getState() : {};
    data=localCatalog(region,registry.records);localRevision=revision;failure='';
    if(!data.facilities.some(f=>f.id===selectedFacilityId))selectedFacilityId='';
    if(!data.stops.some(s=>s.id===selectedStopId))selectedStopId='';
    if(!data.facilities.length)mode='stops';
    ui.search.disabled=false;ui.retry.hidden=true;ui.heading.textContent=data.regionLabel+'の施設・乗り場';ui.modeStops.textContent='乗り場一覧';
    ui.searchLabel.textContent=mode==='stops'?'MPを検索':'施設を検索';ui.search.placeholder=mode==='stops'?'MP番号・乗り場名・サービス名':'施設名・住所';
    ui.modeFacilities.setAttribute('aria-pressed',mode==='facilities');ui.modeStops.setAttribute('aria-pressed',mode==='stops');
    renderList();renderSelection();updateSummary();draw();
    setStatus('施設 '+data.facilities.length+'件 / 取込停留所 '+data.importedStopCount+'件 / 別表示の台帳 '+data.separateLedgerCount+'件。取込資料とこの端末の現地台帳を表示しています。');
    return true;
  }
  async function fetchCatalog() {
    const controller = new AbortController(), timeout = global.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await global.fetch('./public-data/udc2026.json', {credentials: 'omit', cache: 'no-cache', signal: controller.signal});
      if (!response.ok) throw Error('公開データを読み込めませんでした（' + response.status + '）。');
      if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      const content = await response.text();
      if (new TextEncoder().encode(content).length > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      if (!global.LandmarkGuide) throw Error('施設・写真表示の部品を読み込めませんでした。');
      return global.LandmarkGuide.validate(JSON.parse(content));
    } finally { global.clearTimeout(timeout); }
  }
  function reload() {
    if(requestedRegionKey!=='nakama') {++loadGeneration;try{return Promise.resolve(refreshLocalCatalog(true));}catch(error){failure=error.message;setStatus(failure,true);return Promise.resolve(false);}}
    if (loading) return loading.then(()=>requestedRegionKey==='nakama'&&!data?reload():!!data);
    const generation=++loadGeneration;
    failure = ''; data = null; ++focusRevision;
    ui.retry.hidden = true; ui.search.disabled = true;
    setStatus('施設と実MPの公開データを読み込んでいます…');
    global.NoribaStartup?.showBus?.(ui.status);
    renderList(); renderSelection(); draw();
    loading = (async () => {
      try {
        const loaded = publicCatalog || await fetchCatalog();
        const ready = await global.LandmarkGuide.init(api);
        if (!ready && !await global.LandmarkGuide.refresh()) throw Error('写真表示の公開データを準備できませんでした。');
        publicCatalog = loaded;
        if(generation!==loadGeneration||requestedRegionKey!=='nakama')return false;
        data = mergeNakamaCatalog(loaded,api.expansion?.getRegion());
        ui.heading.textContent='施設・実MPを探す';ui.modeStops.textContent='実MP一覧';
        if (!data.facilities.some(f => f.id === selectedFacilityId)) selectedFacilityId = '';
        if (!data.stops.some(s => s.id === selectedStopId)) selectedStopId = '';
        renderList(); renderSelection(); updateSummary(); if (active) syncGuideSelection(); draw();
        setStatus('施設 ' + data.facilities.length + '件 / 実MP ' + data.stops.length + '地点 / 写真 ' + data.stops.reduce((total, s) => total + rows(s.photos).length, 0) + '枚');
        return true;
      } catch (error) {
        if(generation!==loadGeneration||requestedRegionKey!=='nakama')return false;
        failure = error.name === 'AbortError' ? '公開データの読込が時間内に完了しませんでした。' : error.message || '公開データを読み込めませんでした。';
        setStatus(failure + '「再読込」でお試しください。', true); ui.retry.hidden = false;
        return false;
      } finally { ui.search.disabled = !data; loading = null; }
    })();
    return loading;
  }
  function init(planner, options) {
    if (ui) return loading || Promise.resolve(!!data);
    api = planner;
    const host = options && options.host;
    if (!host || !global.document) return Promise.resolve(false);
    host.classList.add('nf-host'); host.hidden = !active;
    const panel = element('details', {id: 'nf-workspace', class: 'nf-panel'});
    const summary = element('summary', {class: 'nf-summary'}), summaryLabel = element('span', {class: 'nf-summary-label'}, '施設から探す');
    summary.append(element('span', {class: 'nf-search-icon', 'aria-hidden': 'true'}, '⌕'), summaryLabel);
    const body = element('div', {class: 'nf-panel-body'});
    const heading = element('div', {class: 'nf-panel-heading'});
    const headingLabel=element('strong', {}, '施設・実MPを探す');
    heading.append(headingLabel, button('一覧を閉じる', () => { panel.open = false; summary.focus(); }, {class: 'nf-close', 'aria-label': '施設・MPの一覧を閉じる'}));
    const modeControls = element('div', {class: 'nf-modes', role: 'group', 'aria-label': '検索するデータ'});
    const modeFacilities = button('施設一覧', () => changeMode('facilities'), {'data-nf-mode': 'facilities', 'aria-pressed': 'true'});
    const modeStops = button('実MP一覧', () => changeMode('stops'), {'data-nf-mode': 'stops', 'aria-pressed': 'false'});
    modeControls.append(modeFacilities, modeStops);
    const label = element('label', {class: 'nf-search-label', for: 'nf-search'}), searchLabel = element('span', {}, '施設を検索');
    const search = element('input', {id: 'nf-search', type: 'search', placeholder: '施設名・住所・旧名', autocomplete: 'off'});
    label.append(searchLabel, search);
    const count = element('p', {class: 'nf-count', 'aria-live': 'polite'}), list = element('ul', {class: 'nf-list', 'aria-label': '検索結果'});
    const status = element('p', {id: 'nf-status', class: 'nf-status', role: 'status', 'aria-live': 'polite'});
    const retry = button('再読込', reload, {id: 'nf-retry'}); retry.hidden = true;
    const clear = button('選択を解除', clearSelection, {id: 'nf-clear'}); clear.hidden = true;
    const selection = element('section', {id: 'nf-selection', class: 'nf-selection', tabindex: '-1', 'aria-label': '選択した施設とMP'});
    body.append(heading, modeControls, label, count, list, clear, selection, status, retry); panel.append(summary, body); host.append(panel);
    ui = {host, panel, summary, summaryLabel, heading:headingLabel, modeFacilities, modeStops, searchLabel, search, count, list, clear, selection, status, retry};
    search.addEventListener('input', () => { query = search.value; renderList(); });
    global.addEventListener('resize', () => draw());
    panel.addEventListener('toggle',()=>{if(panel.open&&requestedRegionKey!=='nakama')refreshLocalCatalog();if(panel.open&&global.innerWidth<=900&&(facility()||stop()))global.requestAnimationFrame(()=>{body.scrollTop=Math.max(0,selection.offsetTop-body.offsetTop);});});
    global.document.addEventListener('noriba-pilot-region-changed', () => { lastDraw = null; if (overlay) overlay.hidden = true;if(photoDialog&&photoDialog.open)photoDialog.close();if(requestedRegionKey!=='nakama'){requestedRegionKey=api.getRegionSummary().key;data=null;localRevision='';selectedFacilityId='';selectedStopId='';if(active)reload();} });
    global.addEventListener('beforeunload',event=>{if([...guidanceDrafts.values()].some(d=>d.dirty)){event.preventDefault();event.returnValue='';}});
    global.document.addEventListener('noriba-facility-guidance-changed',()=>{if(active&&!guidanceSaving)renderSelection();});
    return reload();
  }
  function getState() {
    return {active, regionKey:data && data.regionKey || requestedRegionKey, loaded: !!data, loading: !!loading, error: failure, mode, query, selectedFacilityId, selectedStopId, panelOpen: !!(ui && ui.panel.open), facilityCount: data ? data.facilities.length : 0, locatedFacilityCount: data ? data.facilities.filter(isPoint).length : 0, stopCount: data ? data.stops.length : 0, photoCount: data ? data.stops.reduce((n, s) => n + rows(s.photos).length, 0) : 0, guidanceSaving};
  }
  const exported = Object.freeze({init, setActive, draw, getState, showGuidance, testing: Object.freeze({filterRows, focusBounds, facilitySymbol, isPoint, localCatalog, mergeNakamaCatalog, savedGuidanceStop})});
  global.NoribaFacilities = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);

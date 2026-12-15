(function (global) {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const point = value => plain(value) && Number.isFinite(value.lat) && Number.isFinite(value.lon) && Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180;
  function text(value, max, label, required=false) {
    if (value == null && !required) return '';
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw Error(label + 'を確認してください。');
    const result=value.trim(); if (required && !result) throw Error(label + 'を入力してください。'); return result;
  }
  function keys(value, allowed, label) {
    if (!plain(value) || Object.keys(value).some(k=>!allowed.includes(k))) throw Error(label + 'の形式を確認してください。');
  }
  function date(value) {
    const out=text(value,10,'確認日',true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(out) || !Number.isFinite(Date.parse(out+'T00:00:00Z')) || new Date(out+'T00:00:00Z').toISOString().slice(0,10)!==out) throw Error('確認日は実在する年月日で入力してください。');
    return out;
  }
  function aliases(value) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length>50) throw Error('施設の別名IDを確認してください。');
    return [...new Set(value.map(v=>text(v,180,'施設の別名ID',true)))];
  }
  function position(value, label, nullable) {
    if (value == null && nullable) return null;
    if (!point(value)) throw Error(label+'を確認してください。');
    return {lat:value.lat,lon:value.lon};
  }
  function normalizeRecord(raw, key) {
    keys(raw,['facilityId','facilityName','facilityAliases','stopId','mpId','mpName','stopLat','stopLon','reason','confirmedOn','confirmedBy','confirmed','recordedAt','municipalityKey','datasetSignature','stopSourceSignature','facilitySourceSignature','facilityPosition'],'案内MPの記録');
    const municipalityKey=text(raw.municipalityKey,180,'自治体ID',true);
    if (municipalityKey!==key) throw Error('案内MPの記録と作業中の自治体が異なります。');
    if (raw.confirmed!==true) throw Error('案内MPの確認を行ってから記録してください。');
    const stop=position({lat:raw.stopLat,lon:raw.stopLon},'案内MPの記録座標');
    const recordedAt=text(raw.recordedAt,40,'記録日時',true);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(recordedAt) || !Number.isFinite(Date.parse(recordedAt))) throw Error('案内MPの記録日時を確認してください。');
    return {facilityId:text(raw.facilityId,180,'施設ID',true),facilityName:text(raw.facilityName,300,'施設名',true),facilityAliases:aliases(raw.facilityAliases),stopId:text(raw.stopId,500,'停留所ID',true),mpId:text(raw.mpId,180,'MP番号',true),mpName:text(raw.mpName,300,'停留所名',true),stopLat:stop.lat,stopLon:stop.lon,reason:text(raw.reason,2000,'指定理由',true),confirmedOn:date(raw.confirmedOn),confirmedBy:text(raw.confirmedBy,120,'確認者'),confirmed:true,recordedAt,municipalityKey,datasetSignature:text(raw.datasetSignature,10000,'資料版',true),stopSourceSignature:text(raw.stopSourceSignature,10000,'停留所の出典',true),facilitySourceSignature:text(raw.facilitySourceSignature,10000,'施設の出典',true),facilityPosition:position(raw.facilityPosition,'施設の記録座標',true)};
  }
  function normalizeSection(raw, key) {
    if (raw == null) return {version:1,assignments:[]};
    keys(raw,['version','assignments'],'施設ごとの案内MP');
    if (raw.version!==1 || !Array.isArray(raw.assignments) || raw.assignments.length>5000) throw Error('施設ごとの案内MPは対応形式1・5000件以内で保存してください。');
    if (JSON.stringify(raw).length>4*1024*1024) throw Error('施設ごとの案内MPの記録は4MiB以内にしてください。');
    const assignments=raw.assignments.map(r=>normalizeRecord(r,key)),seen=new Set();
    for (const r of assignments) for(const id of new Set([r.facilityId,...r.facilityAliases])) {if(seen.has(id))throw Error('施設の案内MPが重複しています。');seen.add(id);}
    return {version:1,assignments};
  }
  function evidence(value, key) {
    const id=typeof value==='string'?value:value&&value.id;
    return key==='nakama'&&global.FacilityEntranceEvidence&&global.FacilityEntranceEvidence.find?global.FacilityEntranceEvidence.find({id}):null;
  }
  function canonicalId(value, key) {
    const id=text(typeof value==='string'?value:value&&value.id,180,'施設ID',true),match=evidence(id,key);
    return match?match.facilityId:id;
  }
  function sourceSignature(value) {
    if (!value) return '';
    const out={};
    for(const key of ['source','sourceKind','sourceRecordId','sourceDate','sourceUrl','sourceUrls','sourceMemo','coordinateBasis','basis','pointStatus','pointNote','positionNote','locationStatus','origin','service'])if(value[key]!=null)out[key]=value[key];
    return JSON.stringify(out);
  }
  function datasetSignature(value){return typeof value==='string'?value:JSON.stringify(value);}
  function contextFacility(ctx,id){return (ctx.facilities||[]).find(f=>canonicalId(f,ctx.municipalityKey)===id)||null;}
  function contextStop(ctx,record){return (ctx.stops||[]).find(s=>String(s.id)===record.stopId)||null;}
  function samePoint(a,b){return a===null&&b===null||point(a)&&point(b)&&Math.abs(a.lat-b.lat)<1e-8&&Math.abs(a.lon-b.lon)<1e-8;}
  function annotate(record,ctx) {
    const reasons=[];
    if(record.municipalityKey!==ctx.municipalityKey)reasons.push('作業中の自治体が異なります。');
    if(record.datasetSignature!==datasetSignature(ctx.datasetSignature))reasons.push('地域の資料版が変わっています。');
    if(ctx.catalogReady===false)reasons.push('現在の施設・実MP資料を読み込んでから照合してください。');
    else {
      const f=contextFacility(ctx,record.facilityId),s=contextStop(ctx,record);
      if(!f)reasons.push('記録した施設が現在の資料にありません。');
      else {if(sourceSignature(f)!==record.facilitySourceSignature)reasons.push('施設の出典・位置根拠が変わっています。');if(!samePoint(point(f)?f:null,record.facilityPosition))reasons.push('施設の代表位置が変わっています。');}
      if(!s)reasons.push('記録したMPが現在の資料にありません。');
      else {if(!point(s)||!samePoint(s,{lat:record.stopLat,lon:record.stopLon}))reasons.push('MPの登録位置が変わっています。');if(sourceSignature(s)!==record.stopSourceSignature)reasons.push('MPの出典・位置根拠が変わっています。');if(s.active===false||s.archived||s.excludeFromNearby)reasons.push('MPが現在の案内対象から外れています。');}
    }
    return {...copy(record),reviewStatus:reasons.length?'needs_review':'current',reviewRequired:!!reasons.length,reviewReasons:reasons,reviewNote:reasons.length?reasons.join(' '):'記録時の施設・MP資料と一致しています。'};
  }
  function create(adapter) {
    if(!adapter||!['getContext','getSection','commit'].every(k=>typeof adapter[k]==='function'))throw Error('案内MPの保存連携を準備できません。');
    function section(ctx=adapter.getContext()){return normalizeSection(adapter.getSection(),ctx.municipalityKey);}
    function get(value){const ctx=adapter.getContext(),id=canonicalId(value,ctx.municipalityKey),raw=section(ctx).assignments.find(r=>r.facilityId===id||r.facilityAliases.includes(id));return raw?annotate(raw,ctx):null;}
    function list(){const ctx=adapter.getContext();return section(ctx).assignments.map(r=>annotate(r,ctx));}
    async function set(payload){
      if(adapter.assertReady)adapter.assertReady();
      keys(payload,['facilityId','facilityName','facilityAliases','stopId','mpId','stopName','stopLat','stopLon','reason','confirmedOn','confirmedBy','confirmed'],'案内MPの入力');
      if(payload.confirmed!==true)throw Error('現地・資料で案内先を確認したことを確かめてから保存してください。');
      const reason=text(payload.reason,2000,'指定理由',true),confirmedOn=date(payload.confirmedOn),confirmedBy=text(payload.confirmedBy,120,'確認者');
      const now=new Date(),today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');if(confirmedOn>today)throw Error('確認日は今日以前の日付を入力してください。');
      const before=adapter.getContext(),key=before.municipalityKey,token=JSON.stringify([key,before.datasetSignature,adapter.getSection(),before.workspaceToken]);
      if(adapter.prepare)await adapter.prepare();
      if(adapter.assertReady)adapter.assertReady();
      const ctx=adapter.getContext();
      if(token!==JSON.stringify([ctx.municipalityKey,ctx.datasetSignature,adapter.getSection(),ctx.workspaceToken]))throw Error('読み込み中に地域か案内記録が変わりました。現在の画面で確認し直してください。');
      if(ctx.catalogReady===false)throw Error('施設・実MPの資料を読み込めませんでした。');
      const id=canonicalId(payload.facilityId,key),f=contextFacility(ctx,id);
      if(!f)throw Error('この地域に登録された施設を選んでください。');
      const stopId=text(payload.stopId||payload.mpId,500,'停留所ID',true),mpId=text(payload.mpId||payload.stopId,180,'MP番号',true),s=(ctx.stops||[]).find(s=>String(s.id)===stopId);
      if(!s||!point(s)||s.active===false||s.archived||s.excludeFromNearby)throw Error('現在の資料で位置を確認できる実MPを選んでください。');
      if(String(s.displayId||s.mpId||s.id)!==mpId)throw Error('選んだ停留所IDとMP番号が一致しません。');
      if((payload.stopLat!==undefined||payload.stopLon!==undefined)&&!samePoint(s,{lat:payload.stopLat,lon:payload.stopLon}))throw Error('選択後にMPの位置が変わっています。選び直してください。');
      const match=evidence(id,key),facilityAliases=[...new Set([String(f.id),String(payload.facilityId),...(match?match.matchedCatalogIds:[])])].filter(x=>x!==id);
      const record=normalizeRecord({facilityId:id,facilityName:String(f.name||payload.facilityName||id),facilityAliases,stopId:String(s.id),mpId,mpName:String(s.name||payload.stopName||mpId),stopLat:s.lat,stopLon:s.lon,reason,confirmedOn,confirmedBy,confirmed:true,recordedAt:new Date().toISOString(),municipalityKey:key,datasetSignature:datasetSignature(ctx.datasetSignature),stopSourceSignature:sourceSignature(s),facilitySourceSignature:sourceSignature(f),facilityPosition:point(f)?{lat:f.lat,lon:f.lon}:null},key);
      const current=section(ctx),next={version:1,assignments:current.assignments.filter(r=>r.facilityId!==id&&!r.facilityAliases.includes(id)).concat([record])};
      await adapter.commit(normalizeSection(next,key));
      return {ok:true,record:get(id)};
    }
    async function remove(value){
      if(adapter.assertReady)adapter.assertReady();
      const ctx=adapter.getContext(),id=canonicalId(value,ctx.municipalityKey),current=section(ctx),next={version:1,assignments:current.assignments.filter(r=>r.facilityId!==id&&!r.facilityAliases.includes(id))};
      if(next.assignments.length!==current.assignments.length)await adapter.commit(next);
      return {ok:true,record:null};
    }
    return Object.freeze({get,list,set,remove});
  }
  const api=Object.freeze({normalizeSection,canonicalId,sourceSignature,annotate,create});
  global.FacilityGuidanceModel=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

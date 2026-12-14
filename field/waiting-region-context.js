(function(global){
  'use strict';
  const clean=value=>typeof value==='string'?value.trim():'';
  const clone=value=>JSON.parse(JSON.stringify(value));
  const active=row=>row&&row.active!==false&&!row.archived&&!row.prototype&&!row.planLink?.prototype;
  function planLink(region,state,sourceId){
    const index=Number.isInteger(state?.selectedScenario)?state.selectedScenario:state?.selected,scenario=state?.scenarios?.[index],signature=clean(state?.datasetSignature);
    if(state?.municipalityKey!==region.key||!signature||region.datasetSignature&&region.datasetSignature!==signature||!scenario||!clean(scenario.id)||!Array.isArray(scenario.activeStopIds)||!scenario.activeStopIds.some(id=>String(id)===sourceId)||!region.stops.some(stop=>String(stop.id)===sourceId)||region.countPlanningProfile)return null;
    return {municipalityKey:region.key,datasetSignature:signature,scenarioId:scenario.id,scenarioLabel:clean(scenario.label)||scenario.id,sourceMPId:sourceId,prototype:false,syncedAt:new Date().toISOString()};
  }
  function captureFields(fields,reference){
    const out=clone(fields);
    if(reference?.planLink&&clean(fields.municipality)===reference.municipality&&clean(fields.mpId)===reference.mpId)out.planLink=clone(reference.planLink);
    else delete out.planLink;
    return out;
  }
  function catalog(region,records=[],state=null){
    if(!region||!clean(region.key)||!clean(region.label)||!Array.isArray(region.stops))throw Error('作業中の地域と停留所を確認できません。本体から開き直してください。');
    const municipality=clean(region.label),service=municipality+'の乗り場',seen=new Set(),stops=[];
    const rows=records.filter(active);
    for(const source of region.stops){
      const id=String(source.id??source.mpId??'').trim();
      if(!id)continue;
      const explicitService=clean(source.service)||clean(region.service)||service;
      // A plan link identifies the dataset's original stop ID. A bare numeric
      // ID never joins a record belonging to a different named service.
      const matched=rows.filter(row=>{
        const link=row.planLink;
        if(link)return link.municipalityKey===region.key&&String(link.sourceMPId)===id;
        return row.municipality===municipality&&row.service===explicitService&&String(row.mpId)===id;
      });
      const identities=matched.length?matched:[{municipality,service:explicitService,mpId:id,name:source.name}];
      for(const row of identities){
        if(!clean(row.municipality)||!clean(row.service))continue;
        const stop={regionKey:region.key,municipality:row.municipality,service:row.service,id:String(row.mpId),name:clean(row.name)||clean(source.name)||id,referenceLocation:{lat:source.lat,lon:source.lon,asOf:region.updatedAt||'',basis:source.coordinateBasis||'取り込んだ地域の停留所位置。現地確認とは別です。'}};
        const link=planLink(region,state,id)||(row.planLink?.municipalityKey===region.key?clone(row.planLink):null);if(link)stop.planLink=link;
        if(source.positionNote)stop.positionNote=source.positionNote;
        if(source.positionReviewRequired)stop.positionReviewRequired=true;
        const identity=JSON.stringify([stop.municipality,stop.service,stop.id]);
        if(!seen.has(identity)){seen.add(identity);stops.push(stop);}
      }
    }
    let excludedPositionCount=0;
    const services=new Set([service,clean(region.service),...region.stops.map(stop=>clean(stop.service))].filter(Boolean));
    for(const row of rows){
      const linked=row.planLink?.municipalityKey===region.key;
      if(!linked&&!(row.municipality===municipality&&services.has(clean(row.service))))continue;
      if(!clean(row.municipality)||!clean(row.service)||!String(row.mpId??'').trim())continue;
      const identity=JSON.stringify([row.municipality,row.service,String(row.mpId)]);
      if(seen.has(identity))continue;
      if(!Number.isFinite(row.lat)||!Number.isFinite(row.lon)||Math.abs(row.lat)>90||Math.abs(row.lon)>180){excludedPositionCount++;continue;}
      const stop={regionKey:region.key,municipality:row.municipality,service:row.service,id:String(row.mpId),name:clean(row.name)||String(row.mpId),referenceLocation:{lat:row.lat,lon:row.lon,asOf:clean(row.observedAt),basis:clean(row.coordinateBasis)||'現地台帳の参考位置'},positionNote:linked?'配置案と対応付けた台帳の地点です。現在の運行・乗降可否・待つ場所は別に確認してください。':'現地台帳に登録した地点です。現在の運行・乗降可否・待つ場所は別に確認してください。'};
      if(linked)stop.planLink=clone(row.planLink);
      if(row.locationReviewRequired){stop.positionReviewRequired=true;stop.positionNote+=' 位置が変更されたため写真との対応を再確認してください。';}
      seen.add(identity);stops.push(stop);
    }
    return {regionKey:region.key,label:municipality,service,stops,excludedPositionCount};
  }
  function read(host=global){
    const key=new URLSearchParams(host.location?.search||'').get('region');
    if(!key)return null;
    let api,region;
    try{api=host.parent!==host?host.parent?.PlannerUI:null;region=api?.expansion?.getRegion();}
    catch(_){throw Error('地域の作業画面に接続できません。本体から開き直してください。');}
    if(!api||!region||region.key!==key)throw Error('この画面の地域と本体の地域が一致しません。本体で地域を選び、機能を開き直してください。');
    const getRecords=()=>{
      const current=api.expansion.getRegion();
      if(!current||current.key!==key)throw Error('本体の地域が変わりました。地域を選び直して開いてください。');
      const records=api.fieldRegistry?.getState()?.records;
      if(!Array.isArray(records))throw Error('本体の現地台帳を読み込めません。台帳の読み込み状態を確認してください。');
      return clone(records);
    };
    const state=api.getState?api.getState():api.expansion.getState?.();
    const context={...catalog(region,getRecords(),state),getRecords};
    context.withRecords=extra=>({...context,...catalog(region,getRecords().concat(extra),state)});
    return context;
  }
  const api=Object.freeze({catalog,read,planLink,captureFields});
  global.WaitingRegionContext=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

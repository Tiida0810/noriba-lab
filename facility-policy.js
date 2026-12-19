(function(global){
  'use strict';
  const VERSION='nakama-facility-scope-20261215';
  const excluded=Object.freeze(['lm:b9c5bbbc5536b79d','lm:5f882de9af10f162','lm:5ecae76aec9ac825']);
  const ids=new Set(excluded),cache=new WeakMap();
  const copy=value=>JSON.parse(JSON.stringify(value));
  function applies(region){return !!region&&region.key==='nakama'&&!region.importMetadata;}
  function excludedIds(values,region){return applies(region)&&Array.isArray(values)?values.filter(id=>ids.has(id)):[];}
  function includesFacility(facility,region){return !applies(region)||!facility||!ids.has(String(facility.id));}
  // Display names only: keep source IDs, coordinates, categories and source signatures intact.
  // Operator/station names: https://www.city.nakama.lg.jp/soshiki/19/1460.html
  const stations=[{"ids":["jr_nakama","lm:71b82e1f0888bf3f"],"name":"JR中間駅","station":"中間","operator":"JR","line":"筑豊本線（福北ゆたか線）"},{"ids":["jr_chikuzen_habu","lm:d3b55c36dc7c9eb3"],"name":"JR筑前垣生駅","station":"筑前垣生","operator":"JR","line":"筑豊本線（福北ゆたか線）"},{"ids":["toritani_station","lm:15c6647ba9e75ba2"],"name":"筑豊電気鉄道 通谷駅","station":"通谷","operator":"筑豊電気鉄道","line":"筑豊電気鉄道線"},{"ids":["lm:84316898b2d3cbb3"],"name":"筑豊電気鉄道 東中間駅","station":"東中間","operator":"筑豊電気鉄道","line":"筑豊電気鉄道線"},{"ids":["lm:c4319e9440237df4"],"name":"筑豊電気鉄道 筑豊中間駅","station":"筑豊中間","operator":"筑豊電気鉄道","line":"筑豊電気鉄道線"},{"ids":["lm:8f8984b09f315163"],"name":"筑豊電気鉄道 希望が丘高校前駅","station":"希望が丘高校前","operator":"筑豊電気鉄道","line":"筑豊電気鉄道線"}];
  const stationById=new Map(stations.flatMap(s=>s.ids.map(id=>[id,s])));
  function presentFacility(facility,region){
    if(!applies(region)||!facility)return facility;
    // Resolve the former map-centre discrepancy only in the built-in Nakama catalogue.
    if(facility.id==='lm:dcf34da5e311c9f5')return {...facility,...{"lat":33.816699,"lon":130.709026,"z":9.9,"locationStatus":"市役所代表点（国立情報学研究所）・入口未確認","evaluationHold":false,"referenceCoordinate":{"lat":33.816699,"lon":130.709026},"sourceKind":"NII_GEOSHAPE","sourceUrl":"https://geoshape.ex.nii.ac.jp/city/resource/40215A1968.html","physicalEntranceVerified":false,"elevationSource":{"source":"国土地理院 1m（レーザ）","nativeResolutionM":1,"url":"https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=130.709026&lat=33.816699&outtype=JSON","method":"代表点の標高API・2026-12-19","surfaceVerified":false}}};
    const station=stationById.get(String(facility.id));if(!station)return facility;
    const aliases=[...new Set([...(Array.isArray(facility.aliases)?facility.aliases:[]),facility.name,station.station,station.station+'駅',...(station.operator==='筑豊電気鉄道'?['ちくてつ '+station.station+'駅']:[])].filter(a=>typeof a==='string'&&a&&a!==station.name))];
    return {...facility,name:station.name,aliases,railwayOperator:station.operator,railwayLine:station.line};
  }
  function apply(region){
    if(!applies(region))return region;
    if(cache.has(region))return cache.get(region);
    const facilities=(region.facilities||[]).filter(f=>includesFacility(f,region)).map(f=>presentFacility(f,region));
    const result={...region,facilities,countDefaultFacilityIds:(region.countDefaultFacilityIds||[]).filter(id=>!ids.has(id)),facilitySelectionRevision:VERSION};
    cache.set(region,result);return result;
  }
  function migrateLearning(record,region){
    const removed=excludedIds(record&&record.exercise&&record.exercise.facilityIds,region);
    if(!removed.length)return record;
    const result=copy(record);result.exercise.facilityIds=result.exercise.facilityIds.filter(id=>!ids.has(id));result.contextSignature=null;
    if(result.proposalProvenance&&typeof result.proposalProvenance==='object'&&!Array.isArray(result.proposalProvenance))result.proposalProvenance.facilitySelectionReview={revision:VERSION,excludedIds:removed};
    return result;
  }
  function migrateCount(record,region){
    if(!excludedIds(record&&record.facilityIds,region).length)return record;
    const result=copy(record);result.facilityIds=result.facilityIds.filter(id=>!ids.has(id));result.facilitySelectionConfirmed=false;return result;
  }
  function migrationNotice(learning,count,region){
    const removed=[...new Set([...excludedIds(learning&&learning.exercise&&learning.exercise.facilityIds,region),...excludedIds(count&&count.facilityIds,region)])];
    return removed.length?'施設対象から外した一般医院を、保存済みの目的地選択から除きました。配置・写真・記録は保持しています。目的地を確認し、必要に応じて選び直してください。':'';
  }
  function proposalNeedsReview(proposal,region){return applies(region)&&!!proposal&&(excludedIds(proposal.options&&proposal.options.facilityIds,region).length>0||!!proposal.facilitySelectionReview);}
  const api=Object.freeze({VERSION,excludedIds,includesFacility,applies,presentFacility,apply,migrateLearning,migrateCount,migrationNotice,proposalNeedsReview});
  global.NoribaFacilityPolicy=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

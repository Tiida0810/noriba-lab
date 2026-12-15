(function(global){
  'use strict';
  const VERSION='nakama-facility-scope-20261215';
  const excluded=Object.freeze(['lm:b9c5bbbc5536b79d','lm:5f882de9af10f162','lm:5ecae76aec9ac825']);
  const ids=new Set(excluded),cache=new WeakMap();
  const copy=value=>JSON.parse(JSON.stringify(value));
  function applies(region){return !!region&&region.key==='nakama'&&!region.importMetadata;}
  function excludedIds(values,region){return applies(region)&&Array.isArray(values)?values.filter(id=>ids.has(id)):[];}
  function includesFacility(facility,region){return !applies(region)||!facility||!ids.has(String(facility.id));}
  function apply(region){
    if(!applies(region))return region;
    if(cache.has(region))return cache.get(region);
    const facilities=(region.facilities||[]).filter(f=>includesFacility(f,region));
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
  const api=Object.freeze({VERSION,excludedIds,includesFacility,applies,apply,migrateLearning,migrateCount,migrationNotice,proposalNeedsReview});
  global.NoribaFacilityPolicy=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

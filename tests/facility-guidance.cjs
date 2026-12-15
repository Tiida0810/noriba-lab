const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const model = require('../facility-guidance.js');
const Sessions = require('../workspace-sessions.js');
const copy = v=>JSON.parse(JSON.stringify(v));
const source = fs.readFileSync(__dirname+'/../index.html','utf8');
const evidenceContext={window:global};
vm.runInNewContext(fs.readFileSync(__dirname+'/../facility-entrance-evidence.js','utf8'),evidenceContext);
const bundle=JSON.parse(fs.readFileSync(__dirname+'/../public-data/udc2026.json','utf8'));
const input=()=>({facilityId:'aeon_nakama',facilityName:'イオンなかま店',facilityAliases:['lm:6db86ed159a45b29'],stopId:'513',mpId:'513',stopName:'イオンなかま店',reason:'入口と標柱を現地で照合したため。',confirmedOn:'2026-12-15',confirmedBy:'担当者A',confirmed:true});
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function harness(){
  let ctx={municipalityKey:'nakama',datasetSignature:'fixture',catalogReady:true,facilities:copy(bundle.facilities),stops:copy(bundle.stops),workspaceToken:'nakama:1'},saved=model.normalizeSection(null,'nakama'),history=[],future=[],revision=0;
  const h={get ctx(){return ctx;},set ctx(v){ctx=v;},get saved(){return copy(saved);},set saved(v){saved=copy(v);},history,prepare:null,fail:false};
  h.api=model.create({getContext:()=>ctx,getSection:()=>saved,prepare:async()=>{if(h.prepare)await h.prepare();},commit(next){if(h.fail)throw Error('保存容量エラー');history.push(copy(saved));future=[];saved=copy(next);revision++;return {ok:true};}});
  h.undo=()=>{future.push(copy(saved));saved=history.pop();revision++;};h.redo=()=>{history.push(copy(saved));saved=future.pop();revision++;};h.revision=()=>revision;return h;
}
test('confirmed guidance is saved under canonical facility identity and aliases retrieve the same record',async()=>{
  const h=harness(),result=await h.api.set({...input(),facilityId:'lm:6db86ed159a45b29'});
  assert.equal(result.ok,true);assert.equal(result.record.facilityId,'aeon_nakama');assert.equal(result.record.mpId,'513');assert.equal(result.record.reviewStatus,'current');
  assert.deepEqual(h.api.get('aeon_nakama'),h.api.get({id:'lm:6db86ed159a45b29'}));
  assert.equal(result.record.mpName,bundle.stops.find(s=>s.id==='513').name);
  const copyRecord=h.api.get('aeon_nakama');copyRecord.reason='outside edit';assert.notEqual(h.api.get('aeon_nakama').reason,'outside edit');
  assert.equal(h.saved.assignments.length,1);
});
test('JSON export and validation retain the record; old work without guidance becomes empty',async()=>{
  const h=harness();await h.api.set(input());
  const work={format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:'nakama',expansionWork:{format:'noriba-extension-work',version:1,municipalityKey:'nakama',guidance:h.saved}};
  const imported=JSON.parse(JSON.stringify(work));assert.deepEqual(model.normalizeSection(imported.expansionWork.guidance,'nakama'),h.saved);
  assert.deepEqual(model.normalizeSection(undefined,'nakama'),{version:1,assignments:[]});
  assert.throws(()=>model.normalizeSection(h.saved,'umi'),/自治体/);
});
test('missing and changed sources or coordinates trigger review without deleting the original record',async()=>{
  const h=harness();await h.api.set(input());const before=h.saved;
  h.ctx.stops.find(s=>s.id==='513').lat+=.0001;h.ctx.stops.find(s=>s.id==='513').coordinateBasis='異なる資料';
  let r=h.api.get('aeon_nakama');assert.equal(r.reviewStatus,'needs_review');assert.match(r.reviewNote,/登録位置/);assert.match(r.reviewNote,/出典/);assert.deepEqual(h.saved,before);
  h.ctx.stops=[];r=h.api.get('aeon_nakama');assert.match(r.reviewNote,/現在の資料にありません/);assert.deepEqual(h.saved,before);
  h.ctx.catalogReady=false;assert.match(h.api.get('aeon_nakama').reviewNote,/読み込んでから/);
});
test('unconfirmed, incomplete, malformed, unknown and mismatched input cannot overwrite a saved assignment',async()=>{
  const h=harness();await h.api.set(input());const before=h.saved,revision=h.revision();
  const invalid=[{confirmed:false},{reason:''},{reason:'\u0000'},{confirmedOn:'2026-02-30'},{confirmedOn:'昨日'},{confirmedOn:'9999-12-31'},{facilityId:'not-a-facility'},{stopId:'NZ001',mpId:'NZ001'},{mpId:'514'},{stopLat:0,stopLon:0},{stopLat:33},{reason:'a'.repeat(2001)},{extra:true}];
  for(const patch of invalid){await assert.rejects(h.api.set({...input(),...patch}));assert.deepEqual(h.saved,before);}
  assert.equal(h.revision(),revision);
  const duplicate=copy(before);duplicate.assignments.push(copy(duplicate.assignments[0]));assert.throws(()=>model.normalizeSection(duplicate,'nakama'),/重複/);
});
test('failed persistence and a region switch during loading preserve existing records',async()=>{
  const h=harness();await h.api.set(input());const before=h.saved;
  h.fail=true;await assert.rejects(h.api.set({...input(),reason:'変更'}),/保存容量/);assert.deepEqual(h.saved,before);
  await assert.rejects(h.api.remove('aeon_nakama'),/保存容量/);assert.deepEqual(h.saved,before);
  h.fail=false;const pending=deferred();h.prepare=()=>pending.promise;const setting=h.api.set(input());h.ctx={...h.ctx,municipalityKey:'umi',workspaceToken:'regional:2'};h.saved={version:1,assignments:[]};pending.resolve();await assert.rejects(setting,/地域か案内記録/);assert.equal(h.saved.assignments.length,0);
});
test('set and removal participate in undo and redo without altering a comparison plan',async()=>{
  const h=harness(),plans=[{id:'A',stops:['NZ001']}],before=copy(plans);
  await h.api.set(input());assert.equal(h.saved.assignments.length,1);h.undo();assert.equal(h.api.get('aeon_nakama'),null);h.redo();assert.equal(h.api.get('aeon_nakama').mpId,'513');
  await h.api.remove('lm:6db86ed159a45b29');assert.equal(h.api.get('aeon_nakama'),null);h.undo();assert.equal(h.api.get('aeon_nakama').mpId,'513');assert.deepEqual(plans,before);
});
test('workspace archive persists guidance, restores it after reload, and keeps entrance profiles separate',async()=>{
  const h=harness();await h.api.set(input());
  let current={current:{municipalityKey:'nakama',expansionWork:{guidance:h.saved}},views:{},historyByRegion:{},savedByRegion:{}};
  const storage=new Map(),adapter={datasetId:'fixture',storage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},assertReady(){},capture:()=>current,restore:v=>{current=copy(v);},initialize:profile=>{current={current:{municipalityKey:profile,expansionWork:{guidance:{version:1,assignments:[]}}},views:{},historyByRegion:{},savedByRegion:{}};}};
  const controller=Sessions.create(adapter);assert.equal(controller.persist().ok,true);
  current={current:{municipalityKey:'umi'},views:{},historyByRegion:{},savedByRegion:{}};
  const reloaded=Sessions.create(adapter);assert.equal((await reloaded.restorePersisted()).ok,true);assert.deepEqual(current.current.expansionWork.guidance,h.saved);
  assert.equal((await reloaded.switchProfile('learning')).ok,true);assert.equal(current.current.expansionWork.guidance.assignments.length,0);
  assert.equal((await reloaded.switchProfile('regional')).ok,true);assert.deepEqual(current.current.expansionWork.guidance,h.saved);
});
function functionPart(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
test('the application transaction rolls back the record, undo history and revision when browser persistence fails',async()=>{
  const original={work:{guidance:{version:1,assignments:[]}},history:{nakama:{past:[],future:[],current:{}}},revision:2,saved:{nakama:'saved'}};
  let renderCalls=0;
  const ctx={clone:copy,$:()=>null,facilityGuidanceSaving:false,state:{expansionWork:copy(original.work),historyByRegion:copy(original.history),revision:2,savedByRegion:copy(original.saved),municipalityKey:'nakama'},localDraftTimer:null,expansionDirtyCache:{},clearTimeout(){},expansionWork:()=>ctx.state.expansionWork,expansionSetWork:(key,value)=>{ctx.state.expansionWork[key]=value;ctx.state.historyByRegion.nakama.past.push('changed');ctx.state.revision++;},workspaceSessions:{persistDurable:async()=>({ok:false,reason:'保存容量不足'})},renderFacilityResults:()=>renderCalls++,updateEditUI(){},queueLocalDraft(){},expansionNotify(){},document:{dispatchEvent(){}},CustomEvent:function(){}};
  vm.createContext(ctx);vm.runInContext(functionPart('  async function commitFacilityGuidance(next){','  function expansionWork(){'),ctx);
  await assert.rejects(ctx.commitFacilityGuidance({version:1,assignments:['new']}),/保存容量不足/);
  assert.deepEqual(ctx.state.expansionWork,original.work);assert.deepEqual(ctx.state.historyByRegion,original.history);assert.equal(ctx.state.revision,2);assert.deepEqual(ctx.state.savedByRegion,original.saved);assert.equal(renderCalls,1);
});
test('application transport paths carry the guidance expansion section through ordinary work, views and workspace archives',()=>{
  assert.match(source,/field:window\.PlanningExpansionField,guidance:window\.FacilityGuidanceModel/);
  const exportFn=functionPart('  function exportState()', '  function validateStoredParameters');
  assert.match(exportFn,/expansionWork:clone\(expansionWork\(\)\)/);
  const restoreFn=functionPart('  function restoredRegionArgs', '  function moveHistory');assert.match(restoreFn,/expansionWork:x\.expansionWork/);
  assert.match(functionPart('  function setRegion(key, restored)', '  function renderStatus()'),/expansionWork:clone\(state\.expansionWork\)/);
  assert.match(functionPart('  function workspaceSessionCapture()', '  function workspaceSessionValidate'),/current:exportState\(\),views:state\.views/);
});

test('adding DEM elevation evidence preserves a saved guidance assignment and its confirmation',async()=>{
  const h=harness();
  for(const stop of h.ctx.stops)for(const key of ['elevationM','elevationSource','elevationBasis','elevationEvidence'])delete stop[key];
  await h.api.set(input());
  const savedBefore=h.saved,shownBefore=h.api.get('aeon_nakama'),revisionBefore=h.revision(),historyBefore=copy(h.history);
  const stop=h.ctx.stops.find(s=>s.id==='513');
  Object.assign(stop,{elevationM:3.9,elevationSource:'DEM1A',elevationBasis:'受領地理院地図の登録座標に表示された標高。路面の実測値ではありません。'});
  const shownAfter=h.api.get('aeon_nakama');
  assert.deepEqual(shownAfter,shownBefore);
  assert.deepEqual(h.api.get('lm:6db86ed159a45b29'),shownBefore);
  assert.equal(shownAfter.stopId,'513');assert.equal(shownAfter.mpId,'513');
  assert.equal(shownAfter.reason,input().reason);assert.equal(shownAfter.confirmedOn,input().confirmedOn);
  assert.equal(shownAfter.confirmed,true);assert.equal(shownAfter.reviewStatus,'current');assert.equal(shownAfter.reviewRequired,false);
  assert.deepEqual(h.saved,savedBefore);assert.equal(h.revision(),revisionBefore);assert.deepEqual(h.history,historyBefore);
  // The prior work record also remains current when restored against the enriched catalog.
  h.saved=model.normalizeSection(JSON.parse(JSON.stringify(savedBefore)),'nakama');
  assert.deepEqual(h.api.get('aeon_nakama'),shownBefore);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const guide = require('../landmark-guide.js');
const bundle = JSON.parse(fs.readFileSync(__dirname + '/../public-data/udc2026.json', 'utf8'));
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
function implementation(name) {
  const start = html.indexOf('  function ' + name + '(');
  assert(start >= 0, name);
  const end = html.indexOf('\n  function ', start + 1);
  return html.slice(start, end);
}
function beforeWork() {
  return {format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:'nakama',datasetSignature:'fixture',evaluationSourceRevision:'fixture',populationClassificationId:'fixture',recordKinds:['learning','decision'],selectedScenario:2,scenarios:['A','B','C'].map(id=>({id,label:'仮配置',activeStopIds:['NZ001','NZ002'],customStops:[]})),parameters:{uphillWeight:10},commonLandmarks:[],transitReferenceLayer:{},transitQuery:{},transitDraft:{fields:{}},evaluationMode:'mp',accessPolicy:{coverage:'declared_complete',coverageFingerprint:'old'},accessModes:['drt'],accessDraft:null,accessPolicyPending:false,viewPreferences:{populationClassificationId:'fixture'},learningRecord:{old:'learning'},decisionNote:{old:'decision'},countPlanning:{old:'counts'},expansionWork:{workflow:{history:['old']},map:{preserve:true}},pilotWork:{preserve:true}};
}
function restoreHarness() {
  let projections = 0;
  const m = {key:'nakama',stops:[{id:'NZ001'},{id:'NZ002'}]};
  const context = {window:{MPFieldRegistry:{normalizeRecord:r=>({...r,key:JSON.stringify([r.municipality,r.service,r.mpId])})},PopulationMesh:{getProfile:id=>({id})}},municipalities:[m],letters:['A','B','C'],labels:['A','B','C'],clone:copy,validCoord:guide.point,placementBounds:()=>[130,33,131,34],unknownChecks:()=>({}),signature:()=> 'fixture',comparisonSourceRevision:()=> 'fixture',facilitySourceRevision:()=> 'fixture',equalSignature:(a,b)=>JSON.stringify(a)===JSON.stringify(b),stops:m=>m.stops,stopId:s=>s.id,lon:p=>p.lon,lat:p=>p.lat,normalizeLandmarks:copy,validateStoredParameters:copy,normalizeTransit:copy,validateTransitQuery:copy,normalizeTransitDraft:copy,validateAccessPolicy:copy,validateViewPreferences:copy,normalizeAccessDraft:copy,normalizeLearning:copy,normalizePilotWork:copy,normalizeExpansionWork:copy,validateDecisionNote:copy,normalizeCountPlanning:copy,placedInput:()=>{projections++;throw Error('Unexpected coordinate projection');}};
  for (const name of ['fieldRegistryHash','fieldRegistryCandidate','restoreFieldRegistryCandidate','validateImported']) vm.runInNewContext(implementation(name),context);
  return {restore:d=>context.validateImported(d),projections:()=>projections};
}
test('169 public positions become separate equal A/B/C baselines; source work and registry remain unchanged',()=>{
  const before=beforeWork(), prior=JSON.stringify(before), original=JSON.stringify(bundle), work=guide.comparisonWork(before,bundle);
  assert.equal(JSON.stringify(before),prior);assert.equal(JSON.stringify(bundle),original);
  assert.equal(work.parameters.uphillWeight,0);assert.equal(work.learningRecord,null);assert.equal(work.decisionNote,null);assert.equal(work.countPlanning,null);assert.deepEqual(work.recordKinds,[]);
  assert.deepEqual(work.expansionWork.map,{preserve:true});assert.equal(work.expansionWork.workflow,null);
  assert.equal(work.accessPolicy.coverage,'partial');assert.equal(work.accessPolicy.coverageFingerprint,null);
  for(const plan of work.scenarios){assert.deepEqual(plan.activeStopIds,[]);assert.equal(plan.customStops.length,169);for(const [i,p] of plan.customStops.entries()){assert.equal(p.lat,bundle.stops[i].lat);assert.equal(p.lon,bundle.stops[i].lon);assert.equal(p.z,null);assert.equal(p.source,'field_registry_coordinate');assert.equal(p.fieldRegistryLink.mpId,bundle.stops[i].id);}}
  assert.deepEqual(work.scenarios[0].customStops,work.scenarios[1].customStops);
  work.scenarios[1].customStops[0].active=false;assert.equal(work.scenarios[0].customStops[0].active,true);
});
test('actual schema13 import branch preserves every coordinate across JSON save/restore without road projection',()=>{
  const h=restoreHarness(), work=guide.comparisonWork(beforeWork(),bundle);
  const restored=h.restore(JSON.parse(JSON.stringify(work)));
  assert.equal(h.projections(),0);
  for(const [i,plan] of restored.scenarios.entries())for(const [j,p] of plan.customStops.entries()){const src=work.scenarios[i].customStops[j];assert.equal(p.lat,src.lat);assert.equal(p.lon,src.lon);assert.equal(p.z,null);assert.deepEqual(copy(p.originalCoordinate),src.originalCoordinate);assert.equal(p.fieldRegistryLink.mpId,src.fieldRegistryLink.mpId);}
  const second=h.restore(JSON.parse(JSON.stringify({...work,scenarios:restored.scenarios})));
  assert.deepEqual(copy(second.scenarios),copy(restored.scenarios));assert.equal(h.projections(),0);
  const tampered=copy(work);tampered.scenarios[0].customStops[0].originalCoordinate.lat+=.00001;
  assert.throws(()=>h.restore(tampered),/入力座標/);
  const mismatch=copy(work);mismatch.scenarios[0].customStops[0].fieldRegistryLink.mpId='999';
  assert.throws(()=>h.restore(mismatch),/対応が一致/);
});
test('locations excluded from guidance and null coordinates never enter the comparison baseline',()=>{
  const data=copy(bundle);data.stops[0].excludeFromNearby=true;data.stops[1].lat=null;data.stops[1].lon=null;
  const work=guide.comparisonWork(beforeWork(),data);assert.equal(work.scenarios[0].customStops.length,167);
  assert(!work.scenarios[0].customStops.some(s=>[data.stops[0].id,data.stops[1].id].includes(s.fieldRegistryLink.mpId)));
});
test('guarded work replacement blocks pending/fixed/stale state and preserves saved-state fingerprint',()=>{
  let pending=false,locked=false,loads=0,updates=0,current={municipalityKey:'nakama',value:'old'};
  const context={state:{municipalityKey:'nakama',dragPreview:null,savedByRegion:{nakama:'original-saved'},revision:1},guardLearningInputs:()=>pending,expansionPendingInputs:()=>false,expansionLocked:()=>locked,expansionComparable:JSON.stringify,exportState:()=>current,loadWork:raw=>{loads++;current=copy(raw);context.state.savedByRegion.nakama='incorrect-markSaved';return {municipalityKey:'nakama'};},updateEditUI:()=>updates++,queueLocalDraft:()=>{}};
  // Extract only the two functions, excluding the following adapter constant.
  vm.runInNewContext(implementation('publicMpComparisonAssertReady'),context);
  vm.runInNewContext(implementation('publicMpComparisonApply').split('\n  const publicMpComparison=')[0],context);
  const next={municipalityKey:'nakama',value:'actual'};
  pending=true;assert.throws(()=>context.publicMpComparisonApply(next,current),/入力中/);assert.equal(loads,0);pending=false;
  locked=true;assert.throws(()=>context.publicMpComparisonApply(next,current),/固定/);locked=false;
  assert.throws(()=>context.publicMpComparisonApply(next,{municipalityKey:'nakama',value:'stale'}),/作業が変わり/);assert.equal(loads,0);
  context.publicMpComparisonApply(next,copy(current));assert.equal(loads,1);assert.equal(updates,1);assert.equal(context.state.savedByRegion.nakama,'original-saved');
  context.loadWork=raw=>{current=copy(raw);context.state.savedByRegion.nakama='incorrect-markSaved';throw Error('render failed after replacement');};
  assert.throws(()=>context.publicMpComparisonApply({municipalityKey:'nakama',value:'after-error'},copy(current)),/render failed/);
  assert.equal(context.state.savedByRegion.nakama,'original-saved');assert.equal(updates,2);
});
test('all inline application scripts remain syntactically valid',()=>{
  let checked=0;
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc\s*=|\btype\s*=/.test(match[1])&&match[2].trim()){new vm.Script(match[2]);checked++;}
  assert(checked>=10);assert(html.includes("version:'8.29.2'"));assert(html.includes('公開版8.29.2'));
});

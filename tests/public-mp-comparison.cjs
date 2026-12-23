const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const guide = require('../landmark-guide.js');
const bundle = JSON.parse(fs.readFileSync(__dirname + '/../public-data/udc2026.json', 'utf8'));
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
function implementation(name) {
  const start = html.indexOf('\n  function ' + name + '(');
  assert(start >= 0, name);
  const end = html.indexOf('\n  function ', start + 1);
  return html.slice(start, end);
}
function beforeWork() {
  return {format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:'nakama',datasetSignature:'fixture',evaluationSourceRevision:'fixture',populationClassificationId:'fixture',recordKinds:['learning','decision'],selectedScenario:2,scenarios:['A','B','C'].map(id=>({id,label:'仮配置',activeStopIds:['NZ001','NZ002'],customStops:[]})),parameters:{uphillWeight:10},commonLandmarks:[],transitReferenceLayer:{},transitQuery:{},transitDraft:{fields:{}},evaluationMode:'mp',accessPolicy:{coverage:'declared_complete',coverageFingerprint:'old'},accessModes:['drt'],accessDraft:null,accessPolicyPending:false,viewPreferences:{populationClassificationId:'fixture'},learningRecord:{old:'learning'},decisionNote:{old:'decision'},countPlanning:{old:'counts'},expansionWork:{workflow:{history:['old']},map:{preserve:true}},pilotWork:{preserve:true}};
}
function restoreHarness({allowProjection=false}={}) {
  let projections = 0;
  const m = {key:'nakama',stops:[{id:'NZ001'},{id:'NZ002'}]};
  const context = {window:{MPFieldRegistry:{normalizeRecord:r=>({...r,key:JSON.stringify([r.municipality,r.service,r.mpId])})},PopulationMesh:{getProfile:id=>({id})}},municipalities:[m],letters:['A','B','C'],labels:['A','B','C'],clone:copy,validCoord:guide.point,placementBounds:()=>[130,33,131,34],unknownChecks:()=>({}),signature:()=> 'fixture',comparisonSourceRevision:()=> 'fixture',facilitySourceRevision:()=> 'fixture',equalSignature:(a,b)=>JSON.stringify(a)===JSON.stringify(b),stops:m=>m.stops,stopId:s=>s.id,lon:p=>p.lon,lat:p=>p.lat,normalizeLandmarks:copy,validateStoredParameters:copy,normalizeTransit:copy,validateTransitQuery:copy,normalizeTransitDraft:copy,validateAccessPolicy:copy,validateViewPreferences:copy,normalizeAccessDraft:copy,normalizeLearning:copy,normalizePilotWork:copy,normalizeExpansionWork:copy,validateDecisionNote:copy,normalizeCountPlanning:copy,placedInput:(m,p,id)=>{projections++;if(!allowProjection)throw Error('Unexpected coordinate projection');return {...p,id};}};
  for (const name of ['fieldRegistryHash','fieldRegistryCandidate','restoreFieldRegistryCandidate','validateImported']) vm.runInNewContext(implementation(name),context);
  return {restore:d=>context.validateImported(d),projections:()=>projections};
}
test('213 public positions become separate equal A/B/C baselines; source work and registry remain unchanged',()=>{
  const before=beforeWork(), prior=JSON.stringify(before), original=JSON.stringify(bundle), work=guide.comparisonWork(before,bundle);
  assert.equal(JSON.stringify(before),prior);assert.equal(JSON.stringify(bundle),original);
  assert.equal(work.parameters.uphillWeight,0);assert.equal(work.learningRecord,null);assert.equal(work.decisionNote,null);assert.equal(work.countPlanning,null);assert.deepEqual(work.recordKinds,[]);
  assert.deepEqual(work.expansionWork.map,{preserve:true});assert.equal(work.expansionWork.workflow,null);
  assert.equal(work.accessPolicy.coverage,'partial');assert.equal(work.accessPolicy.coverageFingerprint,null);
  for(const plan of work.scenarios){assert.deepEqual(plan.activeStopIds,[]);assert.equal(plan.customStops.length,213);for(const [i,p] of plan.customStops.entries()){assert.equal(p.lat,bundle.stops[i].lat);assert.equal(p.lon,bundle.stops[i].lon);assert.equal(p.z,bundle.stops.find(s=>s.id===p.fieldRegistryLink.mpId).elevationM??null);assert.equal(p.source,'field_registry_coordinate');assert.equal(p.fieldRegistryLink.mpId,bundle.stops[i].id);}}
  assert.deepEqual(work.scenarios[0].customStops,work.scenarios[1].customStops);
  work.scenarios[1].customStops[0].active=false;assert.equal(work.scenarios[0].customStops[0].active,true);
});
test('actual schema13 import branch preserves every coordinate across JSON save/restore without road projection',()=>{
  const h=restoreHarness(), work=guide.comparisonWork(beforeWork(),bundle);
  const restored=h.restore(JSON.parse(JSON.stringify(work)));
  assert.equal(h.projections(),0);
  for(const [i,plan] of restored.scenarios.entries())for(const [j,p] of plan.customStops.entries()){const src=work.scenarios[i].customStops[j];assert.equal(p.lat,src.lat);assert.equal(p.lon,src.lon);assert.equal(p.z,bundle.stops.find(s=>s.id===p.fieldRegistryLink.mpId).elevationM??null);assert.deepEqual(copy(p.originalCoordinate),src.originalCoordinate);assert.equal(p.fieldRegistryLink.mpId,src.fieldRegistryLink.mpId);}
  const second=h.restore(JSON.parse(JSON.stringify({...work,scenarios:restored.scenarios})));
  assert.deepEqual(copy(second.scenarios),copy(restored.scenarios));assert.equal(h.projections(),0);
  const tampered=copy(work);tampered.scenarios[0].customStops[0].originalCoordinate.lat+=.00001;
  assert.throws(()=>h.restore(tampered),/入力座標/);
  const mismatch=copy(work);mismatch.scenarios[0].customStops[0].fieldRegistryLink.mpId='999';
  assert.throws(()=>h.restore(mismatch),/対応が一致/);
});
test('locations excluded from guidance and null coordinates never enter the comparison baseline',()=>{
  const data=copy(bundle);data.stops[0].excludeFromNearby=true;data.stops[1].lat=null;data.stops[1].lon=null;
  const work=guide.comparisonWork(beforeWork(),data);assert.equal(work.scenarios[0].customStops.length,211);
  assert(!work.scenarios[0].customStops.some(s=>[data.stops[0].id,data.stops[1].id].includes(s.fieldRegistryLink.mpId)));
});

test('newly acquired MPs enter every 213-point comparison with original coordinates and no initial virtual stops',()=>{
  const prior=beforeWork(),work=guide.comparisonWork(prior,bundle),ids=['208','209','210','220','221','222','223','224','225','226','227','228','238','239','240',...Array.from({length:29},(_,i)=>String(401+i))];
  for(const plan of work.scenarios){
    assert.deepEqual(plan.activeStopIds,[]);assert.equal(plan.customStops.length,213);assert.equal(new Set(plan.customStops.map(p=>p.id)).size,213);
    for(const id of ids){const stop=bundle.stops.find(s=>s.id===id),point=plan.customStops.find(p=>p.fieldRegistryLink.mpId===id);assert(point,id);assert.equal(point.lat,stop.lat);assert.equal(point.lon,stop.lon);assert.equal(point.z,stop.elevationM??null);assert.deepEqual(point.originalCoordinate,{lat:stop.lat,lon:stop.lon});}
  }
  assert.deepEqual(prior.scenarios[0].activeStopIds,['NZ001','NZ002']);
});

test('Synthetic MP429 source-position caution survives all three comparisons and JSON restore without contaminating MP428',()=>{
  const note='検証用注記', fixture=JSON.parse(JSON.stringify(bundle));fixture.stops.find(s=>s.id==='429').positionNote=note;
  const before=beforeWork(),work=guide.comparisonWork(before,fixture);
  assert.ok(note);assert.match(work.notice,/213地点/);assert.doesNotMatch(work.notice,/部分的な配置比較/);
  const restored=restoreHarness().restore(JSON.parse(JSON.stringify(work)));
  for(const snapshot of [work,restored])for(const plan of snapshot.scenarios){
    const last=plan.customStops.find(stop=>stop.fieldRegistryLink.mpId==='429'),previous=plan.customStops.find(stop=>stop.fieldRegistryLink.mpId==='428');
    assert.ok(last.fieldRegistryLink.coordinateBasis.includes(note));assert.ok(!previous.fieldRegistryLink.coordinateBasis.includes(note));
    assert.equal(last.active,true);assert.equal(last.z,bundle.stops.find(stop=>stop.id==='429').elevationM??null);assert.equal(last.lat,bundle.stops.find(stop=>stop.id==='429').lat);assert.equal(last.lon,bundle.stops.find(stop=>stop.id==='429').lon);
  }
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
  assert(checked>=10);assert(html.includes("version:'8.37.1'"));assert(html.includes('公開版8.37.1'));
  assert(html.includes('./landmark-guide.js?v=8.36.0'),'updated landmark APIs must bypass the old cached script');
});


function mapCreditHarness() {
  const m={key:'nakama',countPlanningProfile:{kind:'nakama_fresh213'},stops:Array.from({length:213},(_,i)=>({id:'NZ'+String(i+1).padStart(3,'0')}))};
  const original={activeStopIds:m.stops.map(p=>p.id),customStops:[]};
  const real=guide.comparisonWork(beforeWork(),bundle).scenarios[0];
  const credit={innerHTML:''},empty={};
  const context={state:{selected:0,scenarios:[copy(original),copy(real),copy(real)],map:{width:300,height:300,bounds:null}},letters:['A','B','C'],stops:m=>m.stops,stopId:p=>p.id,region:()=>m,scenario:()=>context.state.scenarios[context.state.selected],esc:s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;'),document:{querySelector:selector=>selector==='.map-credit'?credit:null},window:{},resizeCanvas:()=>{},pilotMapSymbolScale:()=>1,expansionCurrentFilter:null};
  context.$=id=>id==='planner-map'?{width:300,getContext:()=>({setTransform(){},clearRect(){},fillRect(){}})}:id==='map-empty'?empty:null;
  for(const name of ['countPrototypeMapLabel','updateCountPrototypeMapCredit','searchView','drawMap'])vm.runInNewContext(implementation(name),context);
  return {context,credit,m,original,real,draw:()=>context.drawMap()};
}

test('map credit follows the selected real or initial plan on the actual draw path, including restoration',()=>{
  const h=mapCreditHarness();h.draw();
  assert.match(h.credit.innerHTML,/A案／初期213地点の計算仮配置（現行MP未入力）/);
  h.context.state.selected=1;h.draw();
  assert.match(h.credit.innerHTML,/B案／実MPの登録位置を基にした配置案 213地点/);
  assert.doesNotMatch(h.credit.innerHTML,/現行MP未入力|計算仮配置|全213地点の一部/);assert.match(h.credit.innerHTML,/受領資料による参考位置/);
  // A saved/restored work object, rather than a transient launch flag, determines the note.
  h.context.state.scenarios=JSON.parse(JSON.stringify([h.real,h.real,h.original]));h.context.state.selected=0;h.draw();
  assert.match(h.credit.innerHTML,/A案／実MPの登録位置/);
  h.context.state.scenarios=JSON.parse(JSON.stringify([h.original,h.original,h.original]));h.draw();
  assert.match(h.credit.innerHTML,/A案／初期213地点/);
  assert.match(h.credit.innerHTML,/© OpenStreetMap contributors.*国土数値情報N03/);
});

test('a real-position subset still identifies its incomplete 212-of-213 scope',()=>{
  const h=mapCreditHarness();h.context.state.selected=1;h.context.state.scenarios[1].customStops[0].active=false;h.draw();
  assert.match(h.credit.innerHTML,/212地点（全213地点の一部）/);assert.doesNotMatch(h.credit.innerHTML,/初期213地点の計算仮配置/);
});

test('mixed, edited and inactive points are not described as a complete real-MP baseline',()=>{
  const h=mapCreditHarness(),s=copy(h.real);h.context.state.selected=2;h.context.state.scenarios[2]=s;
  s.activeStopIds=['NZ001','NZ002'];s.customStops[0].active=false;s.customStops.push({id:'manual',active:true},{id:'disabled',active:false});h.draw();
  assert.match(h.credit.innerHTML,/C案／初期仮配置 2地点・実MP由来 212地点・その他の追加候補 1地点（検討用）/);
  assert.doesNotMatch(h.credit.innerHTML,/現行MP未入力|全213地点の一部/);
  s.activeStopIds=[];s.customStops=[{id:'manual',active:true}];h.draw();
  assert.match(h.credit.innerHTML,/その他の追加候補 1地点（検討用）/);
  s.customStops[0].active=false;h.draw();assert.match(h.credit.innerHTML,/計算対象の配置点なし/);
  s.activeStopIds=['NZ001'];h.draw();assert.match(h.credit.innerHTML,/初期仮配置から1地点を使用（現行MP未入力）/);
});

test('map credit does not override imported/other municipality sources or repeatedly rewrite unchanged notes',()=>{
  const h=mapCreditHarness();let writes=0,value='';Object.defineProperty(h.credit,'innerHTML',{get:()=>value,set:x=>{value=x;writes++;}});
  h.draw();h.draw();assert.equal(writes,1);
  h.m.key='other';h.credit.innerHTML='別自治体の出典';h.draw();assert.equal(h.credit.innerHTML,'別自治体の出典');assert.equal(writes,2);
  h.m.key='nakama';delete h.m.countPlanningProfile;h.draw();assert.equal(h.credit.innerHTML,'別自治体の出典');
});

test('automatic candidate source mesh and generation gain survive imports; old optional fields stay optional',()=>{
  const work=guide.comparisonWork(beforeWork(),bundle),candidate={id:'test-auto-evidence',name:'Automatic example',lat:33.81,lon:130.70,originalCoordinate:{lat:33.81,lon:130.70},source:'calculated_heuristic_candidate',sourceMeshId:'census:250:5030558631',estimatedGain:35,active:true};
  work.scenarios[0].customStops.push(candidate);
  const h=restoreHarness({allowProjection:true}),restored=h.restore(copy(work));
  assert.equal(restored.scenarios[0].customStops.at(-1).sourceMeshId,candidate.sourceMeshId);
  assert.equal(restored.scenarios[0].customStops.at(-1).estimatedGain,35);
  for(const field of ['sourceMeshId','estimatedGain'])delete candidate[field];
  const legacy=h.restore(copy(work)).scenarios[0].customStops.at(-1);
  assert.equal(Object.hasOwn(legacy,'sourceMeshId'),false);assert.equal(Object.hasOwn(legacy,'estimatedGain'),false);
  candidate.sourceMeshId=null;candidate.estimatedGain=null;
  const nullable=h.restore(copy(work)).scenarios[0].customStops.at(-1);
  assert.equal(nullable.sourceMeshId,null);assert.equal(nullable.estimatedGain,null);
});
test('invalid candidate generation evidence is rejected before replacing work',()=>{
  const h=restoreHarness({allowProjection:true});
  for(const [field,value] of [['sourceMeshId',23],['sourceMeshId',''],['sourceMeshId','x'.repeat(501)],['estimatedGain','35'],['estimatedGain',NaN],['estimatedGain',Infinity]]){
    const work=guide.comparisonWork(beforeWork(),bundle);
    work.scenarios[0].customStops.push({id:'test-invalid-evidence',name:'Invalid',lat:33.81,lon:130.70,source:'calculated_heuristic_candidate',[field]:value});
    assert.throws(()=>h.restore(work),/生成元メッシュID|生成時の改善参考値/);
  }
});
test('municipality aliases include Nakama display, legacy and plain labels without aliasing other regions',()=>{
  const ctx={municipalityDisplayLabel:m=>m.key==='nakama'?'中間市（配置比較）':m.label};vm.runInNewContext(implementation('fieldMunicipalityAliases'),ctx);
  assert.deepEqual(copy(ctx.fieldMunicipalityAliases({key:'nakama',label:'中間市（仮配置比較）'})),['nakama','中間市（仮配置比較）','中間市（配置比較）','中間市']);
  assert.deepEqual(copy(ctx.fieldMunicipalityAliases({key:'umi',label:'宇美町'})),['umi','宇美町']);
});

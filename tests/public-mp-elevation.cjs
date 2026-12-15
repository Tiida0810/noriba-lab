'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const G=require('../landmark-guide.js'),C=require('../field/mp-field-registry.js');global.MPFieldRegistry=C;
const S=require('../field/field-stop-catalog.js'),P=require('../public-field-export.js');
const source=fs.readFileSync(__dirname+'/../index.html','utf8'),clone=x=>JSON.parse(JSON.stringify(x));
const fixture=()=>({schemaVersion:1,totalPlanned:2,stops:[{id:'513',name:'イオン',lat:33.824,lon:130.721,elevationM:3.9,elevationSource:'DEM1A',elevationBasis:'原資料の地理院地図表示。測量値ではありません。',photos:[],videos:[]},{id:'101',name:'元データに標高がない地点',lat:33.821,lon:130.691,photos:[],videos:[]}],facilities:[]});
function work(data=fixture()){return G.comparisonWork({schemaVersion:13,municipalityKey:'nakama',parameters:{uphillWeight:10}},data);}
function part(name){const a=source.indexOf('\n  function '+name+'('),b=source.indexOf('\n  function ',a+1);assert(a>=0&&b>a,name);return source.slice(a,b);}
function restoration(bundle=fixture()){
 const context={window:{MPFieldRegistry:C,LandmarkGuide:G},facilityGuidanceCatalog:bundle,validCoord:G.point,placementBounds:()=>[130,33,131,34],unknownChecks:()=>({})};
 vm.createContext(context);for(const name of ['fieldRegistryHash','fieldRegistryCandidate','restoreFieldRegistryCandidate'])vm.runInContext(part(name),context);
 return {candidate:r=>context.fieldRegistryCandidate(r,'field-'+context.fieldRegistryHash(C.keyOf(r))),restore:(p,key='nakama')=>context.restoreFieldRegistryCandidate(p,{key})};
}
test('reference elevations enter every real-MP baseline, retain source and preserve unknown values',()=>{
 const raw=fixture(),before=JSON.stringify(raw),result=work(raw);
 for(const s of result.scenarios){assert.equal(s.customStops[0].z,3.9);assert.equal(s.customStops[1].z,null);assert.equal(s.customStops[0].fieldRegistryLink.elevationSource,'DEM1A');assert.match(s.customStops[0].fieldRegistryLink.elevationBasis,/測量値ではありません/);assert.equal(s.customStops[0].lat,raw.stops[0].lat);}
 assert.equal(result.parameters.uphillWeight,0);assert.equal(JSON.stringify(raw),before);
 raw.stops[0].elevationM=0;assert.equal(work(raw).scenarios[0].customStops[0].z,0);
});
test('known and missing height records survive scenario save/restore and repeated history restoration',()=>{
 const h=restoration(),plans=work().scenarios;
 for(const p of plans[0].customStops){let r=h.restore(clone(p));assert.equal(r.z,p.z);assert.equal(r.fieldRegistryLink.elevationSource,p.fieldRegistryLink.elevationSource);r=h.restore(clone(r));assert.equal(r.z,p.z);assert.deepEqual(clone(r.originalCoordinate),p.originalCoordinate);}
 const known=clone(plans[0].customStops[0]);known.z=0;assert.equal(h.restore(known).z,0);assert.equal(h.restore(known).fieldRegistryLink.elevationSource,'');assert.match(h.restore(known).fieldRegistryLink.elevationBasis,/元の出典値との一致は未確認/);
 known.z=123;const edited=h.restore(known);assert.equal(edited.z,123);assert.equal(edited.fieldRegistryLink.elevationSource,'');assert.match(edited.fieldRegistryLink.elevationBasis,/作業ファイル内で変更された標高/);assert.equal(edited.fieldRegistryLink.coordinateBasis,known.fieldRegistryLink.coordinateBasis);const reread=h.restore(clone(edited));assert.equal(reread.z,123);assert.equal(reread.fieldRegistryLink.elevationSource,'');assert.match(reread.fieldRegistryLink.elevationBasis,/一致は未確認/);
 known.z='3.9';assert.throws(()=>h.restore(known),/標高/);
});
test('legacy missing height is supplemented only for the exact original MP position and identity',()=>{
 const h=restoration(),old=clone(work().scenarios[0].customStops[0]);old.z=null;delete old.fieldRegistryLink.elevationM;delete old.fieldRegistryLink.elevationSource;delete old.fieldRegistryLink.elevationBasis;
 const before=JSON.stringify(old),restored=h.restore(old);assert.equal(restored.z,3.9);assert.equal(JSON.stringify(old),before);assert.equal(restored.fieldRegistryLink.coordinateBasis,old.fieldRegistryLink.coordinateBasis);
 for(const mutate of [p=>{p.lat+=.000001;p.originalCoordinate.lat=p.lat;},p=>{p.lon+=.000001;p.originalCoordinate.lon=p.lon;},p=>{p.fieldRegistryLink.service='他社';p.fieldRegistryLink.key=JSON.stringify(['中間市','他社','513']);},p=>{p.source='manual';},p=>{p.id='field-wrong';}]){const p=clone(old);mutate(p);assert.equal(G.supplementCandidateElevation(p,fixture(),'nakama').z,null);}
 assert.equal(G.supplementCandidateElevation(old,fixture(),'other').z,null);
 const excluded=fixture();excluded.stops[0].excludeFromNearby=true;assert.equal(G.supplementCandidateElevation(old,excluded,'nakama').z,null);
 const absent=fixture();delete absent.stops[0].elevationM;assert.equal(G.supplementCandidateElevation(old,absent,'nakama').z,null);
 const mismatch=clone(old);mismatch.originalCoordinate.lat+=.000001;assert.equal(G.supplementCandidateElevation(mismatch,fixture(),'nakama').z,null);
});
test('saved views retain labels, inactive flags, custom numbers and other municipalities',()=>{
 const raw=fixture(),plans=work(raw).scenarios;plans[0].label='担当者の案';plans[0].customStops[0].z=null;plans[0].customStops[0].active=false;plans[1].customStops[0].z=15;
 const before=JSON.stringify(plans),next=G.supplementScenarioElevations(plans,raw,'nakama');assert.equal(next[0].customStops[0].z,3.9);assert.equal(next[0].customStops[0].active,false);assert.equal(next[0].label,'担当者の案');assert.equal(next[1].customStops[0].z,15);assert.equal(JSON.stringify(plans),before);
 assert.deepEqual(G.supplementScenarioElevations(plans,raw,'other'),plans);
});
test('stop catalog and capture fields preserve numeric height and DEM provenance without changing position warnings',()=>{
 const raw=fixture();raw.stops[0].positionNote='位置を再確認してください。';const catalog=S.parse(S.stringify(S.fromPublicData(raw))),entry=catalog.entries[0],fields=S.createCaptureFields(entry);
 assert.equal(entry.elevationM,3.9);assert.equal(entry.positionNote,raw.stops[0].positionNote);assert.match(entry.elevationBasis,/DEM1A/);assert.equal(fields.elevationM,3.9);assert.match(fields.coordinateBasis,/DEM1A/);assert.match(fields.coordinateBasis,/測量値ではありません/);assert.equal(fields.notes,raw.stops[0].positionNote);
 assert.equal(catalog.entries[1].elevationM,null);assert.equal(S.createCaptureFields(catalog.entries[1]).elevationM,null);
 const record=C.normalizeRecord(fields),round=S.fromRegistry({schemaVersion:2,updatedAt:new Date().toISOString(),records:[record]});assert.equal(round.entries[0].elevationM,3.9);assert.match(round.entries[0].elevationBasis,/DEM1A/);
 const point=restoration().candidate(fields);assert.equal(point.z,3.9);assert.match(point.fieldRegistryLink.coordinateBasis,/DEM1A/);
});
test('public photo HTML work carries height and source without editing the catalog or unknown fields',async()=>{
 const raw=fixture(),before=JSON.stringify(raw),result=await P.prepareWorkspace(raw,{registry:C,baseURL:'https://tiida0810.github.io/noriba-lab/'});
 assert.equal(result.workspace.records[0].elevationM,3.9);assert.match(result.workspace.records[0].notes,/DEM1A/);assert.match(result.workspace.records[0].notes,/測量値ではありません/);assert.equal(result.workspace.records[1].elevationM,null);assert.equal(JSON.stringify(raw),before);
});
test('malformed public elevations fail explicitly and never become zero',()=>{
 for(const bad of ['3.9',false,Infinity,NaN,-1000,10001]){const raw=fixture();raw.stops[0].elevationM=bad;assert.throws(()=>G.validate(raw),/標高/);assert.throws(()=>S.fromPublicData(raw),/標高|位置/);assert.throws(()=>P.validateCatalog(raw),/標高/);}
 const raw=fixture();raw.stops[0].elevationM=null;assert.equal(G.publicElevation(raw.stops[0]),null);assert.equal(work(raw).scenarios[0].customStops[0].z,null);
});
test('cold Nakama resume loads the public MP catalog before running the restore action',async()=>{
 const bundle=JSON.parse(fs.readFileSync(__dirname+'/../public-data/udc2026.json','utf8'));Object.assign(bundle.stops[0],{elevationM:4.1,elevationSource:'DEM1A',elevationBasis:'参考値'});
 const calls=[],ctx={window:{LandmarkGuide:{...G,loadComparisonData:async()=>{calls.push('public');return bundle;}}},municipalities:[{key:'nakama'}],regionLoadGeneration:0,regionLoading(){},regionStore:{load:async()=>calls.push('road'),releaseExcept(){}},state:{municipalityKey:'nakama'},$(){},refreshLearning(){},toast(){},regionPicker:null};
 vm.createContext(ctx);vm.runInContext('let nakamaInitialScenarios=null,facilityGuidanceCatalog=null;'+source.slice(source.indexOf('  async function ensureNakamaInitialScenarios()'),source.indexOf('  function defaultScenario('))+source.slice(source.indexOf('  async function withRegionData('),source.indexOf('  function bindJapanRegionPicker()')),ctx);
 await ctx.withRegionData('nakama',()=>calls.push('restore'));assert.deepEqual(calls,['public','road','restore']);
 assert.equal(vm.runInContext('facilityGuidanceCatalog.stops[0].elevationM',ctx),4.1);
});
test('entry resume synchronizes current locked-plan history and undo/redo retain supplemented heights',async()=>{
 const old=work(),raw=fixture();for(const s of old.scenarios)for(const p of s.customStops){p.z=null;delete p.fieldRegistryLink.elevationM;delete p.fieldRegistryLink.elevationSource;delete p.fieldRegistryLink.elevationBasis;}
 old.expansionWork={guidance:{records:[{mpId:'513',reason:'確認した入口から案内する'}]}};
 const prior=clone(old);prior.scenarios[0].label='前の案';const snapshot={current:clone(old),views:{},historyByRegion:{nakama:{past:[prior],current:clone(old),future:[]}},savedByRegion:{nakama:'保存時の指紋'},revision:3,mapMode:'inspect',mapPanel:'closed'};
 const before=JSON.stringify(snapshot),messages=[],ctx={state:{municipalityKey:'nakama',scenarios:[],viewPreferences:{},selected:0,accessGeneration:0,resultsGeneration:0},window:{},clone,clearTimeout(){},calcTimer:0,accessTimer:0,workspaceSessionValidate(){},withRegionData:async(k,fn)=>fn(),validateImported:d=>({m:{key:d.municipalityKey},scenarios:G.supplementScenarioElevations(d.scenarios,raw,d.municipalityKey)}),cancelMapGesture(){},restoredRegionArgs:x=>x,setMode(){},expansionMapPast:new Map(),expansionViewRevision:0,workspaceSessionRefresh(){},workspaceSessionMapPanel:'closed',workspaceFitPending:null,letters:['A','B','C'],expansionLocked:()=>true,learningViolation:()=>null,invalidateCoverage(){},recordEdit(){},renderEditor(){},renderCards(){},renderSensitivity(){},scheduleCalculation(){},updateEditUI(){},queueLocalDraft(){},toast:m=>messages.push(m)};
 ctx.setRegion=(k,r)=>{ctx.state.municipalityKey=k;ctx.state.scenarios=clone(r.scenarios);};ctx.scenario=()=>ctx.state.scenarios[0];ctx.canonicalEditState=()=>({...clone(old),scenarios:clone(ctx.state.scenarios)});
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('  async function workspaceSessionRestore('),source.indexOf('  async function workspaceSessionInitialize(')),ctx);
 const a=source.indexOf('  function changed() {const history='),b=source.indexOf('\n  function ',a+1);vm.runInContext(source.slice(a,b),ctx);vm.runInContext(part('moveHistory'),ctx);
 await ctx.workspaceSessionRestore(snapshot);
 assert.equal(ctx.state.scenarios[0].customStops[0].z,3.9);assert.deepEqual(clone(ctx.state.historyByRegion.nakama.current.scenarios),clone(ctx.state.scenarios));assert.deepEqual(clone(ctx.state.historyByRegion.nakama.past[0]),prior);assert.deepEqual(clone(ctx.state.historyByRegion.nakama.current.expansionWork),old.expansionWork);assert.equal(JSON.stringify(snapshot),before);
 ctx.changed();assert.equal(messages.length,0);assert.equal(ctx.state.scenarios[0].customStops[0].z,3.9);
 ctx.state.scenarios[0].customStops[0].lat+=.01;assert.equal(ctx.changed(),false);assert.equal(ctx.state.scenarios[0].customStops[0].lat,raw.stops[0].lat);assert.equal(ctx.state.scenarios[0].customStops[0].z,3.9);
 ctx.moveHistory('undo');assert.equal(ctx.state.scenarios[0].label,'前の案');assert.equal(ctx.state.scenarios[0].customStops[0].z,3.9);
 ctx.moveHistory('redo');assert.equal(ctx.state.scenarios[0].customStops[0].z,3.9);assert.equal(ctx.state.scenarios[0].label,old.scenarios[0].label);
});
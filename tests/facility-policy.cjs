'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),vm=require('node:vm');
const P=require('../facility-policy.js'),W=require('../facility-workspace.js').testing,C=require('../public-data/udc2026.json');
const clone=value=>JSON.parse(JSON.stringify(value));
const IDS=['lm:b9c5bbbc5536b79d','lm:5f882de9af10f162','lm:5ecae76aec9ac825'];
const chunk=fs.readFileSync(path.join(__dirname,'../region-data-runtime/nakama-part-001.js'),'utf8');
const original=JSON.parse(zlib.gunzipSync(Buffer.from(chunk.match(/registerChunk\("nakama",0,1,"([^"]+)"/)[1],'base64')));
const source=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function implementation(name){const at=source.indexOf('\n  function '+name+'('),end=source.indexOf('\n  function ',at+1);assert(at>=0&&end>at);return source.slice(at,end);}
function moduleSource(api){const at=source.search(new RegExp('global\\.'+api+'\\s*='));assert(at>=0,api);const start=Math.max(source.lastIndexOf('(function(global)',at),source.lastIndexOf('(function (global)',at));const end=source.indexOf(';',source.indexOf('\n})(',at))+1;return source.slice(start,end);}
function context(){const c={NoribaFacilityPolicy:P};const code=['LearningMode','MPCountPlanningState'].map(moduleSource).join('\n')+'\n'+['normalizeLearning','normalizeCountPlanning'].map(implementation).join('\n')+'\nreturn {normalizeLearning,normalizeCountPlanning};';Object.assign(c,new Function('window','clone','stops','stopId','facilities',code)(c,clone,m=>m.stops,s=>s.id,m=>P.apply(m).facilities));return c;}

test('built-in Nakama active facility scope removes exactly three clinics without touching source data or real MPs',()=>{
 const before=JSON.stringify(original),pub=JSON.stringify(C),m=P.apply(original);assert.equal(original.facilities.length,23);assert.equal(m.facilities.length,20);assert(m.facilities.every(f=>!IDS.includes(f.id)));assert(m.facilities.some(f=>f.name==='なかま病院'));assert.equal(m.datasetSignature,original.datasetSignature);assert.equal(m.sourceSignature,original.sourceSignature);assert.strictEqual(m.stops,original.stops);assert.strictEqual(m.countCandidateStops,original.countCandidateStops);assert(m.countDefaultFacilityIds.every(id=>!IDS.includes(id)));assert.equal(JSON.stringify(original),before);assert.equal(JSON.stringify(C),pub);assert.equal(C.stops.length,213);assert.equal(C.stops.reduce((n,s)=>n+s.photos.length,0),427);assert.strictEqual(P.apply(original),m);
});

test('public and comparison lists merge into 31 active facilities, retaining hospital and schools',()=>{
 const evidenceContext={};evidenceContext.window=evidenceContext;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../facility-entrance-evidence.js'),'utf8'),evidenceContext);
 const merged=W.mergeNakamaCatalog(C,original,f=>evidenceContext.FacilityEntranceEvidence.find(f));assert.equal(merged.facilities.length,31);assert(merged.facilities.every(f=>!IDS.includes(f.id)));assert(merged.facilities.some(f=>f.id==='nakama_hospital'));assert.equal(merged.facilities.filter(f=>/学校$/.test(f.category)).length,10);
});

test('other regions and imported regions with colliding IDs are unchanged',()=>{
 for(const m of [{...original,key:'umi'},{...original,importMetadata:{settings:{}}}]){assert.strictEqual(P.apply(m),m);assert(P.includesFacility({id:IDS[0]},m));assert.deepEqual(P.excludedIds(IDS,m),[]);}
});

test('old learning selections remove clinics but retain plans, notes, remaining targets and unknown-ID checks',()=>{
 const ctx=context(),raw=ctx.LearningMode.emptyRecord();raw.startedAt='2026-12-15T00:00:00Z';raw.prediction='保存した予想';raw.contextSignature='old-context';raw.exercise={kind:'blank',maxStops:5,objective:'facilities',facilityIds:[IDS[0],original.facilities.find(f=>f.name==='なかま病院').id],mustKeepIds:[],excludeIds:[],minSpacingM:30,facilityWeight:.5};raw.proposalProvenance={options:{facilityIds:raw.exercise.facilityIds.slice()},storedPlan:'keep'};const before=JSON.stringify(raw),next=ctx.normalizeLearning(raw,original,[]);assert.equal(next.exercise.facilityIds.length,1);assert.equal(next.prediction,raw.prediction);assert.equal(next.startedAt,raw.startedAt);assert.equal(next.exercise.maxStops,5);assert.equal(next.contextSignature,null);assert.equal(next.proposalProvenance.storedPlan,'keep');assert(P.proposalNeedsReview(next.proposalProvenance,original));assert.equal(JSON.stringify(raw),before);
 raw.exercise.facilityIds=[IDS[1]];const empty=ctx.normalizeLearning(raw,original,[]);assert.equal(empty.exercise.facilityIds.length,0);assert.equal(empty.startedAt,raw.startedAt);assert.deepEqual(ctx.normalizeLearning(clone(empty),original,[]),empty);assert.match(P.migrationNotice(raw,null,original),/選び直/);
 raw.exercise.facilityIds=['unrecognized-facility'];assert.throws(()=>ctx.normalizeLearning(raw,original,[]),/施設がこの資料/);
});

test('old count selection migrates only retired clinics and preserves applied plan history',()=>{
 const ctx=context(),raw=ctx.MPCountPlanningState.defaults(213);raw.facilityIds=[IDS[0],IDS[2],'manual-landmark'];raw.facilitySelectionConfirmed=true;raw.reasonNotes={x:'残す理由'};raw.lastApplied={referenceScenarioSnapshot:{id:'A',customStops:[{id:'manual'}]},comment:'保存した適用記録'};const before=JSON.stringify(raw),next=ctx.normalizeCountPlanning(raw,original,[]);assert.deepEqual([...next.facilityIds],['manual-landmark']);assert.equal(next.facilitySelectionConfirmed,false);assert.deepEqual(next.lastApplied,raw.lastApplied);assert.deepEqual(next.reasonNotes,raw.reasonNotes);assert.equal(JSON.stringify(raw),before);assert.match(P.migrationNotice(null,raw,original),/写真・記録は保持/);raw.facilityIds=[IDS[0]];const empty=ctx.normalizeCountPlanning(raw,original,[]);assert.equal(empty.facilityIds.length,0);assert.equal(empty.facilitySelectionConfirmed,false);assert.deepEqual(ctx.normalizeCountPlanning(clone(empty),original,[]),empty);
});

test('application routes use filtered facilities and stale signatures without changing global dataset version',()=>{
 assert.match(implementation('evaluationRegion'),/NoribaFacilityPolicy\.apply/);assert.match(implementation('facilityGuidanceContext'),/NoribaFacilityPolicy\.includesFacility/);assert.match(implementation('validateImported'),/NoribaFacilityPolicy\.migrationNotice/);assert.match(implementation('mpInputSignature'),/facilitySelectionRevision/);assert.match(implementation('learningProposalState'),/proposalNeedsReview/);assert.match(source,/src="\.\/facility-policy\.js\?v=[^"]+"/);
});

test('missing policy refuses built-in Nakama with a visible error, and does not block imported or other regions',()=>{
 const c={FacilityElevationSupplement:{apply:m=>m},LandmarkAddresses:{apply:m=>m}};const evaluate=new Function('window',implementation('evaluationRegion')+';return evaluationRegion;')(c);assert.throws(()=>evaluate(original),/施設対象を整理する部品/);for(const m of [{...original,key:'umi'},{...original,importMetadata:{settings:{}}}])assert.strictEqual(evaluate(m),m);
});

test('Nakama station names distinguish JR and Chikutetsu without changing routing or saved-work identity',()=>{
 const expected=new Map([
  ['lm:71b82e1f0888bf3f','JR中間駅'],['lm:d3b55c36dc7c9eb3','JR筑前垣生駅'],
  ['lm:15c6647ba9e75ba2','筑豊電気鉄道 通谷駅'],['lm:84316898b2d3cbb3','筑豊電気鉄道 東中間駅'],
  ['lm:c4319e9440237df4','筑豊電気鉄道 筑豊中間駅'],['lm:8f8984b09f315163','筑豊電気鉄道 希望が丘高校前駅']
 ]),G=require('../facility-guidance.js'),region=P.apply(original);
 for(const [id,name] of expected){
  const old=original.facilities.find(f=>f.id===id),f=region.facilities.find(f=>f.id===id);
  assert.equal(f.name,name);assert(f.aliases.includes(old.name));assert.equal(f.id,old.id);assert.equal(f.lat,old.lat);assert.equal(f.lon,old.lon);assert.equal(f.z,old.z);assert.equal(f.category,old.category);assert.equal(G.sourceSignature(f),G.sourceSignature(old));
  assert.deepEqual(P.presentFacility(f,original),f);
  for(const outside of [{...original,key:'umi'},{...original,importMetadata:{}}])assert.strictEqual(P.presentFacility(old,outside),old);
 }
 assert.strictEqual(region.stops,original.stops);
});

test('operator names and original station names remain searchable in the 31-facility catalog',()=>{
 const evidenceContext={};evidenceContext.window=evidenceContext;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../facility-entrance-evidence.js'),'utf8'),evidenceContext);
 const merged=W.mergeNakamaCatalog(C,original,f=>evidenceContext.FacilityEntranceEvidence.find(f));
 assert.equal(merged.facilities.length,31);
 const jr=W.filterRows(merged.facilities,'JR'),chikutetsu=W.filterRows(merged.facilities,'筑豊電気鉄道');
 assert.equal(jr.length,2);assert.equal(chikutetsu.length,4);assert.equal(W.filterRows(merged.facilities,'ちくてつ').length,4);
 for(const f of [...jr,...chikutetsu])assert.equal(f.category,'駅');
 assert.equal(W.filterRows(merged.facilities,'通谷駅')[0].name,'筑豊電気鉄道 通谷駅');
 assert.equal(W.filterRows(merged.facilities,'希望が丘高校前')[0].name,'筑豊電気鉄道 希望が丘高校前駅');
 assert.equal(C.facilities.find(f=>f.id==='toritani_station').name,'筑豊電気鉄道 通谷駅');
 assert(C.facilities.find(f=>f.id==='toritani_station').aliases.includes('通谷駅'));
});

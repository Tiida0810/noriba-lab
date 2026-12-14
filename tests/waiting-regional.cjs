'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.MPFieldRegistry=require('../field/mp-field-registry.js');
global.FieldCaptureModel=require('../field/field-capture-model.js');
const M=require('../field/waiting-area-model.js'),S=require('../field/waiting-area-store.js'),UI=require('../field/waiting-area-ui.js'),R=require('../field/waiting-region-context.js'),P=require('../field/waiting-photo-sources.js'),L=require('../field/waiting-photo-loader.js'),C=require('../field/field-stop-catalog.js');
const clone=x=>JSON.parse(JSON.stringify(x)),pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
const region=(key='local_a',label='甲市')=>({key,label,stops:[{id:'513',name:'市役所前',lat:34,lon:131}]});
const stop=(city='甲市',service=city+'の乗り場')=>M.normalizeStop({...R.catalog(region(city==='甲市'?'local_a':'local_b',city)).stops[0],service});
const photoRow=(city='甲市',service=city+'の乗り場',extra={})=>({municipality:city,service,mpId:'513',name:'市役所前',photo:{url:pixel,name:city+'.png'},...extra});
function record(s){const r=M.blank(s);r.photo={dataUrl:pixel,width:1,height:1,sourceService:s.service};r.polygon={space:'normalized-photo',closed:true,points:[{x:.1,y:.1},{x:.8,y:.1},{x:.8,y:.8}]};return M.validate(r);}
function indexedDB(){
 const rows=new Map();
 const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
  const tx={};let aborted=false,pending=0,timer;
  function done(){clearTimeout(timer);timer=setTimeout(()=>{if(!aborted&&!pending)tx.oncomplete?.();},0);}
  const store={get(key){const q={};pending++;queueMicrotask(()=>{q.result=clone(rows.get(key)||null);q.onsuccess?.();pending--;done();});return q;},put(row){rows.set(row.id,clone(row));done();},openCursor(){const q={},values=[...rows.values()];let i=0;const step=()=>queueMicrotask(()=>{q.result=i<values.length?{value:clone(values[i++]),continue:step}:null;q.onsuccess?.();if(!q.result)done();});step();return q;}};
  tx.objectStore=()=>store;tx.abort=()=>{aborted=true;queueMicrotask(()=>tx.onabort?.());};return tx;
 }};
 return {rows,factory:{open(){const req={};queueMicrotask(()=>{req.result=db;req.onsuccess?.();});return req;}}};
}
const emptyIDB={databases:async()=>[],open(){throw Error('no nonexistent database should be created');}};
test('a numeric stop ID never implies a different city or an unspecified service',()=>{
 const context=R.catalog(region(),[photoRow('乙市'),photoRow('甲市','別の路線')]);
 assert.equal(context.stops.length,1);assert.equal(context.stops[0].service,'甲市の乗り場');
});
test('explicit plan links expose each service independently and keep original registry IDs',()=>{
 const records=[photoRow('甲市','路線A',{mpId:'A513',planLink:{municipalityKey:'local_a',sourceMPId:'513'}}),photoRow('甲市','路線B',{planLink:{municipalityKey:'local_a',sourceMPId:'513'}}),photoRow('乙市','他市',{planLink:{municipalityKey:'local_b',sourceMPId:'513'}})];
 const context=R.catalog(region(),records);
 assert.deepEqual(context.stops.map(s=>[s.id,s.service]),[['A513','路線A'],['513','路線B']]);
 assert.notEqual(M.keyOfStop(context.stops[0]),M.keyOfStop(context.stops[1]));
 const catalog=C.validate({format:C.FORMAT,schemaVersion:1,exportedAt:new Date().toISOString(),entries:context.stops.map(s=>({municipality:s.municipality,service:s.service,mpId:s.id,name:s.name,lat:s.referenceLocation.lat,lon:s.referenceLocation.lon,elevationM:null,address:''}))});
 assert.equal(catalog.entries.length,2);
});
test('region context has no Nakama fallback when parent is missing or on another region',()=>{
 const host={location:{search:'?region=local_a'},parent:{PlannerUI:{expansion:{getRegion:()=>region('local_b')},fieldRegistry:{getState:()=>({records:[]})}}}};
 assert.throws(()=>R.read(host),/一致/);host.parent=null;assert.throws(()=>R.read(host),/一致/);
 assert.equal(R.read({location:{search:''}}),null);
 let current=region();host.parent={PlannerUI:{expansion:{getRegion:()=>current},fieldRegistry:{getState:()=>({records:[]})}}};
 const context=R.read(host);assert.equal(context.label,'甲市');current=region('local_b');assert.throws(()=>context.getRecords(),/変わりました/);
});
test('store keeps Nakama legacy keys, two cities and two services isolated across reloads',async()=>{
 const db=indexedDB(),store=S.create({indexedDB:db.factory});
 const nakama=M.normalizeStop({municipality:'中間市',service:'のるーとなかま',id:'513',name:'中間',referenceLocation:{lat:33.8,lon:130.7}});
 const identities=[nakama,stop(),stop('乙市'),stop('甲市','甲市別路線')];
 for(const [i,s] of identities.entries()){const r=record(s);r.landmark='記録'+i;await store.save(r,0);}
 assert.equal(db.rows.size,4);assert.ok(db.rows.has('513'));
 for(const [i,s] of identities.entries())assert.equal((await store.get(M.keyOfStop(s))).record.landmark,'記録'+i);
 const list=await store.list();assert.equal(new Set(list.map(row=>row.key)).size,4);
 const loaded=await store.get(M.keyOfStop(stop()));loaded.record.landmark='更新';await store.save(loaded.record,1);
 await assert.rejects(store.save(record(stop()),1),/別の画面/);
 assert.equal((await store.get('513')).record.landmark,'記録0');
});
test('editor selection and import never replace another municipality or service having the same ID',async()=>{
 const stops=[stop(),stop('乙市'),stop('甲市','甲市別路線')],db=indexedDB(),store=S.create({indexedDB:db.factory}),session=UI.createSession({model:M,store,stops,ask:()=>true});
 for(const [i,s] of stops.entries()){const r=record(s);r.landmark='地域'+i;await session.importFrom(async()=>JSON.stringify(r));await session.save();}
 for(const [i,s] of stops.entries()){await session.select(M.keyOfStop(s));assert.equal(session.snapshot().record.landmark,'地域'+i);}
 await assert.rejects(session.select('513'),/登録済み/);
 const foreign=record(stop('丙市'));await assert.rejects(session.importFrom(async()=>JSON.stringify(foreign)),/一覧にありません/);
 assert.equal(session.snapshot().record.stop.service,'甲市別路線');
});
test('existing parent photos are reused only for the exact city and service, with no Nakama public path fallback',async()=>{
 const rows=[photoRow(),photoRow('乙市'),photoRow('甲市','甲市別路線'),photoRow('甲市','甲市の乗り場',{photo:{url:'public-data/photos/513.jpg'}})];
 const source=P.create({allowRegional:true,getRecords:()=>rows,indexedDB:emptyIDB,publicData:{schemaVersion:1,stops:[{id:'513',photos:[{url:'public-data/photos/513.jpg'}]}]}});
 const result=await source.list(stop());assert.equal(result.photos.length,1);assert.equal(result.photos[0].url,pixel);assert.equal(result.photos[0].media.sourceService,'甲市の乗り場');assert.ok(result.warnings.some(w=>w.includes('中間市')));
 const second=await source.list(stop('乙市'));assert.equal(second.photos.length,1);assert.equal(second.photos[0].name,'乙市.png');
 const alternate=await source.list(stop('甲市','甲市別路線'));assert.equal(alternate.photos[0].media.sourceService,'甲市別路線');
 assert.equal(rows[0].photo.waitingArea,undefined);
});
test('non-ASCII and regexp-special regional IDs remain selectable without interpreting them as paths',async()=>{
 const s={...stop(),id:'乗場[1].南口'};
 const result=await P.create({allowRegional:true,indexedDB:emptyIDB,getRecords:()=>[{...photoRow(),mpId:s.id}]}).list(s);
 assert.equal(result.photos.length,1);assert.equal(M.normalizeStop(s).id,s.id);
});
test('regional source service, photo bytes and polygon survive capture export and registry round trip',()=>{
 const s=stop('甲市','路線B'),r=record(s),bundle=M.toCapture(r),registry=global.FieldCaptureModel.toRegistry(bundle);
 assert.equal(registry.records[0].municipality,'甲市');assert.equal(registry.records[0].service,'路線B');assert.equal(registry.records[0].photo.url,pixel);assert.equal(registry.records[0].photo.waitingArea.polygon.length,3);
 const wrong=record(s);wrong.photo.sourceService='路線A';assert.throws(()=>M.validate(wrong),/サービス名/);
});
test('regional photo loader accepts matching saved data and rejects Nakama URLs before fetch',async()=>{
 const s=stop(),candidate={stopId:s.id,url:pixel,media:{url:pixel,sourceService:s.service}},Image=class{set src(value){queueMicrotask(()=>{this.naturalWidth=1;this.naturalHeight=1;this.onload?.();});}};
 const prepared=await L.prepare(candidate,{stop:s,Image});assert.equal(prepared.media.url,pixel);assert.equal(prepared.media.sourceService,s.service);
 await assert.rejects(L.prepare({...candidate,url:'../public-data/photos/513.jpg',media:undefined},{stop:s,fetch:()=>assert.fail('must not fetch')}),/中間市/);
});
test('regional editor never prepares a Nakama public management URL',()=>{
 const link={hidden:false,href:'old',removeAttribute(){delete this.href;}},status={};
 UI.updatePublicLink(link,status,stop());assert.equal(link.hidden,true);assert.equal(link.href,undefined);assert.match(status.textContent,/この地域/);
});

test('a selected regional stop keeps an explicit plan link when the user names the service, but not when changing city or ID',()=>{
 const r=region();r.datasetSignature='dataset-a';
 const state={municipalityKey:r.key,datasetSignature:r.datasetSignature,selectedScenario:0,scenarios:[{id:'A',label:'登録位置',activeStopIds:['513']}]};
 const context=R.catalog(r,[],state),s=context.stops[0],reference={municipality:s.municipality,mpId:s.id,planLink:s.planLink};
 assert.equal(reference.planLink.sourceMPId,'513');assert.equal(reference.planLink.scenarioId,'A');
 const fields=R.captureFields({municipality:'甲市',service:'実際の路線名',mpId:'513',name:'市役所前',photo:{url:pixel},notes:'確認'},reference);
 let bundle=global.FieldCaptureModel.saveDraft(global.FieldCaptureModel.empty(),fields);
 bundle=global.FieldCaptureModel.register(bundle,bundle.entries[0].id,{reviewed:true});
 const restored=global.FieldCaptureModel.parse(global.FieldCaptureModel.stringify(bundle)),registry=global.FieldCaptureModel.toRegistry(restored);
 assert.equal(registry.records[0].planLink.municipalityKey,'local_a');assert.equal(registry.records[0].service,'実際の路線名');
 const matches=R.catalog(r,registry.records,state).stops;assert.equal(matches.length,1);assert.equal(matches[0].service,'実際の路線名');
 const waiting=M.toCapture(record(M.normalizeStop(matches[0])));assert.deepEqual(waiting.entries[0].fields.planLink,matches[0].planLink);
 assert.equal(R.captureFields({...fields,mpId:'514'},reference).planLink,undefined);
 assert.equal(R.captureFields({...fields,municipality:'乙市'},reference).planLink,undefined);
});
test('plan links require the actual dataset, active scenario and original registered stop; legacy capture JSON shape is unchanged',()=>{
 const r={...region(),datasetSignature:'dataset-a'},state={municipalityKey:'local_a',datasetSignature:'dataset-a',selectedScenario:0,scenarios:[{id:'A',activeStopIds:['513']}]};
 assert.ok(R.planLink(r,state,'513'));
 for(const changed of [{...state,datasetSignature:'different'},{...state,municipalityKey:'local_b'},{...state,selectedScenario:9},{...state,scenarios:[{id:'A',activeStopIds:[]}]}])assert.equal(R.planLink(r,changed,'513'),null);
 assert.equal(R.planLink(r,state,'514'),null);assert.equal(R.planLink({...r,countPlanningProfile:{}},state,'513'),null);
 const legacy=global.FieldCaptureModel.saveDraft(global.FieldCaptureModel.empty(),{municipality:'中間市',service:'のるーとなかま',mpId:'513',name:'イオン',notes:'従来'});
 assert.equal(Object.hasOwn(legacy.entries[0].fields,'planLink'),false);
 const wrong={...legacy.entries[0].fields,planLink:{municipalityKey:'x'}};
 assert.throws(()=>global.FieldCaptureModel.saveDraft(global.FieldCaptureModel.empty(),wrong));
});
test('existing registered local memo services are merged into regional choices without importing their photos again',()=>{
 const r=region(),state={municipalityKey:'local_a',datasetSignature:'dataset-a',selectedScenario:0,scenarios:[{id:'A',activeStopIds:['513']}]};
 const api={getState:()=>state,expansion:{getRegion:()=>r},fieldRegistry:{getState:()=>({records:[]})}};
 const ctx=R.read({location:{search:'?region=local_a'},parent:{PlannerUI:api}});
 const memo=photoRow('甲市','新しい路線',{planLink:R.planLink(r,state,'513')});
 const combined=ctx.withRecords([memo]);assert.equal(combined.stops.length,1);assert.equal(combined.stops[0].service,'新しい路線');
 assert.equal(ctx.stops[0].service,'甲市の乗り場');
});

test('new stops linked from the active regional ledger are available beyond the imported CSV, with scenario caveats',()=>{
 const r={...region(),datasetSignature:'dataset-a'},state={municipalityKey:'local_a',datasetSignature:'dataset-a',selectedScenario:0,scenarios:[{id:'A',activeStopIds:['513']}]};
 const link={...R.planLink(r,state,'513'),sourceMPId:'candidate-new'};
 const added=photoRow('甲市','追加検討路線',{mpId:'candidate-new',lat:34.1,lon:131.1,planLink:link,name:'CSVにない追加候補'});
 const separate=photoRow('甲市','甲市の乗り場',{mpId:'701',lat:34.2,lon:131.2});
 const foreign=photoRow('乙市','追加検討路線',{mpId:'candidate-foreign',lat:34.3,lon:131.3,planLink:{...link,municipalityKey:'local_b'}});
 const unavailable=photoRow('甲市','甲市の乗り場',{mpId:'702',lat:null,lon:null});
 const excluded=photoRow('甲市','追加検討路線',{mpId:'prototype',lat:34.1,lon:131.1,planLink:{...link,sourceMPId:'prototype',prototype:true}});
 const ctx=R.catalog(r,[added,separate,foreign,unavailable,excluded],state);
 assert.deepEqual(ctx.stops.map(s=>s.id),['513','candidate-new','701']);assert.equal(ctx.excludedPositionCount,1);
 const candidate=M.normalizeStop(ctx.stops[1]);assert.match(candidate.positionNote,/現在の運行/);assert.equal(candidate.planLink.sourceMPId,'candidate-new');
 assert.equal(M.toCapture(record(candidate)).entries[0].fields.planLink.sourceMPId,'candidate-new');
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
global.MPFieldRegistry=require('../field/mp-field-registry.js');global.FieldCaptureModel=require('../field/field-capture-model.js');
const M=require('../field/waiting-area-model.js'),S=require('../field/waiting-area-store.js'),UI=require('../field/waiting-area-ui.js'),W=require('../workspace-sessions.js');
const clone=x=>JSON.parse(JSON.stringify(x)),pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
const link={municipalityKey:'local_a',datasetSignature:'dataset-a',scenarioId:'A',scenarioLabel:'地域案',sourceMPId:'513',prototype:false,syncedAt:'2026-12-14T00:00:00.000Z'};
const nakama={municipality:'中間市',service:'のるーとなかま',id:'513',name:'中間の地点',referenceLocation:{lat:33.8,lon:130.7}};
function record(stop){const value=M.blank(stop);value.photo={dataUrl:pixel,width:1,height:1,sourceService:stop.service};value.polygon={space:'normalized-photo',closed:true,points:[{x:.1,y:.1},{x:.8,y:.1},{x:.8,y:.8}]};return M.validate(value);}
function memoryIDB(){const rows=new Map(),db={objectStoreNames:{contains:()=>true},close(){},transaction(){const tx={};let aborted=false,pending=0,timer;const done=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!aborted&&!pending)tx.oncomplete?.();},0);};const store={get(key){const q={};pending++;queueMicrotask(()=>{q.result=clone(rows.get(key)||null);q.onsuccess?.();pending--;done();});return q;},put(row){rows.set(row.id,clone(row));done();},openCursor(){const q={},values=[...rows.values()];let i=0;const step=()=>queueMicrotask(()=>{q.result=i<values.length?{value:clone(values[i++]),continue:step}:null;q.onsuccess?.();if(!q.result)done();});step();return q;}};tx.objectStore=()=>store;tx.abort=()=>{aborted=true;queueMicrotask(()=>tx.onabort?.());};return tx;}};return{rows,factory:{open(){const request={};queueMicrotask(()=>{request.result=db;request.onsuccess?.();});return request;}}};}
test('compatible rollback lists only Nakama while same-ID regional rows and linked Nakama metadata survive editing',async()=>{
 const db=memoryIDB(),store=S.create({indexedDB:db.factory});
 const linkedNakama=M.normalizeStop({...nakama,regionKey:'local_a',planLink:link});
 const region=M.normalizeStop({...nakama,municipality:'甲市',service:'路線A',name:'地域の同番号',regionKey:'local_a',planLink:link});
 const otherService=M.normalizeStop({...region,service:'路線B'});
 await store.save(record(linkedNakama),0);await store.save(record(region),0);await store.save(record(otherService),0);
 const protectedRows=clone([...db.rows].filter(([key])=>key!=='513'));
 assert.deepEqual((await store.list()).map(row=>row.id),['513']);assert.equal((await store.all()).length,3);
 const session=UI.createSession({model:M,store,stops:[M.normalizeStop(nakama)],ask:()=>true});await session.select('513');
 assert.deepEqual(session.snapshot().record.stop.planLink,link);session.mutate(r=>{r.description='中間市だけ編集';});await session.save();
 const current=(await store.get('513')).record;assert.equal(current.stop.regionKey,'local_a');assert.deepEqual(current.stop.planLink,link);assert.equal(current.photo.dataUrl,pixel);assert.deepEqual(clone([...db.rows].filter(([key])=>key!=='513')),protectedRows);
 assert.deepEqual(M.toCapture(current).entries[0].fields.planLink,link);
 await assert.rejects(session.importFrom(async()=>JSON.stringify(record(region))),/一覧にありません/);
 assert.deepEqual(clone([...db.rows].filter(([key])=>key!=='513')),protectedRows);
});
test('compatible rollback embedded PC model accepts and preserves newer plan links',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),at=html.indexOf('global.FieldCaptureModel='),start=html.lastIndexOf('\n(function',at)+1,end=html.indexOf(';',html.indexOf('\n})(',at))+1;
 assert.ok(at>0);const context=vm.createContext({TextEncoder,TextDecoder,Date,MPFieldRegistry:global.MPFieldRegistry});vm.runInContext(html.slice(start,end),context);
 const bundle=global.FieldCaptureModel.saveDraft(global.FieldCaptureModel.empty(),{municipality:'甲市',service:'路線A',mpId:'513',name:'地点',notes:'保持',photo:{url:pixel},planLink:link});
 assert.deepEqual(clone(context.FieldCaptureModel.parse(JSON.stringify(bundle))),bundle);
});
test('legacy three-entrance restore refuses a local archive without changing archive or stored drafts',async()=>{
 const archive={format:'noriba-workspace-sessions',version:1,datasetId:'dataset',activeProfile:'local',profiles:{local:{current:{municipalityKey:'local_a'}}}},serialized=JSON.stringify(archive),memory=new Map([['sessions',serialized],['draft:profile:local','new local draft']]);let restored=0;
 const api=W.create({datasetId:'dataset',storageKey:'sessions',storage:{getItem:key=>memory.get(key),setItem:(key,value)=>memory.set(key,value)},assertReady(){},capture:()=>({current:{municipalityKey:'umi'}}),restore:()=>{restored++;},initialize(){},isPristine:()=>true});
 const result=await api.restorePersisted();assert.equal(result.ok,false);assert.equal(restored,0);assert.equal(memory.get('sessions'),serialized);assert.equal(memory.get('draft:profile:local'),'new local draft');assert.equal(JSON.stringify(archive),serialized);
});

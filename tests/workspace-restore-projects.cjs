'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const projects=require('../workspace-restore-projects.js');
const sessions=require('../workspace-sessions.js');
const clone=x=>JSON.parse(JSON.stringify(x));
const region=(key)=>({key,datasetSignature:'signature-'+key,label:key,stops:[{id:'1'}],facilities:[]});
function projectHarness(options={}){
  const regions=new Map((options.existing||[]).map(m=>[m.key,m])),resources=new Set(options.resources||[]),calls=[];
  return {regions,resources,calls,adapter:{
    async parse(file){calls.push('parse:'+file.key);if(file.error)throw Error(file.error);return {municipality:file,work:{mustNotReplace:'workspace archive'}};},
    async register(m){calls.push('register:'+m.key);if(m.key===options.failRegister)throw Error('cannot register');const exists=regions.has(m.key);if(exists&&regions.get(m.key).datasetSignature!==m.datasetSignature)throw Error('existing data differ');if(!exists)regions.set(m.key,m);return {added:!exists};},
    remove(key){calls.push('remove:'+key);regions.delete(key);},
    hasResources:key=>resources.has(key),registerResources(m){resources.add(m.key);},unregisterResources(key){resources.delete(key);},refresh(){calls.push('refresh');}
  }};
}
test('all ZIPs are parsed before registration; a broken ZIP leaves data untouched',async()=>{
  const h=projectHarness({existing:[region('existing')],resources:['existing']});
  await assert.rejects(projects.prepare([region('new'),{key:'broken',error:'invalid ZIP'}],h.adapter),/invalid ZIP/);
  assert.deepEqual([...h.regions.keys()],['existing']);assert.deepEqual([...h.resources],['existing']);assert(!h.calls.some(c=>c.startsWith('register:')));
});
test('partial region registration rolls back only newly added regions and resource shelves',async()=>{
  const h=projectHarness({existing:[region('existing')],resources:['existing'],failRegister:'bad'});
  await assert.rejects(projects.prepare([region('existing'),region('new'),region('bad')],h.adapter),/cannot register/);
  assert.deepEqual([...h.regions.keys()],['existing']);assert.deepEqual([...h.resources],['existing']);assert(!h.calls.includes('remove:existing'));
});
test('rollback restores absent resource shelves too, while committed registration stays available',async()=>{
  const h=projectHarness({existing:[region('existing')]});
  const staged=await projects.prepare([region('existing'),region('new')],h.adapter);
  assert.deepEqual([...h.resources],['existing','new']);await staged.rollback();
  assert.deepEqual([...h.regions.keys()],['existing']);assert.deepEqual([...h.resources],[]);
  const committed=await projects.prepare([region('new')],h.adapter);committed.commit();await committed.rollback();assert(h.regions.has('new'));
});
test('duplicate matching ZIPs register once and conflicting duplicate identities refuse before mutation',async()=>{
  const h=projectHarness(),m=region('new');
  const prepared=await projects.prepare([m,clone(m)],h.adapter);assert.equal(h.calls.filter(c=>c==='register:new').length,1);await prepared.rollback();
  h.calls.length=0;await assert.rejects(projects.prepare([m,{...m,datasetSignature:'other'}],h.adapter),/異なる資料版/);assert(!h.calls.some(c=>c.startsWith('register:')));
});
function work(key,label){return {current:{municipalityKey:key,label},views:{},historyByRegion:{},savedByRegion:{}};}
function sessionHarness(options={}){
  const h=projectHarness({existing:[region('umi')],resources:['umi']});let current=work('umi','startup'),pristine=true,failRestore=options.failRestore||false;
  const adapter={datasetId:'fixture',assertReady(){},capture:()=>current,isPristine:()=>pristine,
    initialize:async key=>{current=work('umi',key);},
    restore:async value=>{current=clone(value);if(failRestore&&value.current.label==='local archive'){failRestore=false;throw Error('restore failed');}},
    validateSnapshot(value){if(!value?.current||!h.regions.has(value.current.municipalityKey))throw Error('missing region ZIP');},
    prepareArchive:async()=>{if(options.failPreflight)throw Error('invalid scenarios');}
  };
  const controller=sessions.create(adapter);return {...h,controller,current:()=>current,dirty:()=>{pristine=false;}};
}
const archive=()=>({format:'noriba-workspace-sessions',version:1,datasetId:'fixture',activeProfile:'local',profiles:{learning:work('umi','learning archive'),regional:work('umi','regional archive'),nakama:work('umi','nakama archive'),local:work('local_a','local archive')}});
test('new-profile archive restores with simultaneous ZIP data without applying ZIP work.json',async()=>{
  const h=sessionHarness(),a=archive();
  const result=await h.controller.restoreSnapshot(a,{prepare:()=>projects.prepare([region('local_a')],h.adapter)});
  assert.equal(result.ok,true);assert.deepEqual(h.current(),a.profiles.local);assert(h.regions.has('local_a'));
  await h.controller.switchProfile('nakama');assert.deepEqual(h.current(),a.profiles.nakama);
  await h.controller.switchProfile('local');assert.deepEqual(h.current(),a.profiles.local);
});
test('dirty or already used page refuses before reading ZIPs and preserves all work',async()=>{
  for(const used of [false,true]){
    const h=sessionHarness();if(used)await h.controller.switchProfile('learning');else h.dirty();const before=clone(h.current());
    const result=await h.controller.restoreSnapshot(archive(),{prepare:()=>projects.prepare([region('local_a')],h.adapter)});
    assert.equal(result.ok,false);assert.deepEqual(h.current(),before);assert.deepEqual(h.calls,[]);
  }
});
test('preflight and work restore failures remove prepared data and preserve the startup work',async()=>{
  for(const options of [{failPreflight:true},{failRestore:true}]){
    const h=sessionHarness(options),before=clone(h.current());
    const result=await h.controller.restoreSnapshot(archive(),{prepare:()=>projects.prepare([region('local_a')],h.adapter)});
    assert.equal(result.ok,false);assert.deepEqual(h.current(),before);assert.deepEqual([...h.regions.keys()],['umi']);assert.deepEqual([...h.resources],['umi']);
    assert.equal(h.controller.getState().profile,'regional');assert.equal(h.controller.getState().recoveryRequired,false);
  }
});
test('missing a required ZIP rolls back other selected ZIPs and preserves startup',async()=>{
  const h=sessionHarness(),before=clone(h.current());
  const result=await h.controller.restoreSnapshot(archive(),{prepare:()=>projects.prepare([region('unrelated')],h.adapter)});
  assert.equal(result.ok,false);assert.match(result.reason,/missing region ZIP/);assert.deepEqual(h.current(),before);assert.deepEqual([...h.regions.keys()],['umi']);
});
test('old three-profile JSON restores without ZIPs or a local profile',async()=>{
  const h=sessionHarness(),a=archive();delete a.profiles.local;a.activeProfile='nakama';
  assert.equal((await h.controller.restoreSnapshot(a)).ok,true);assert.deepEqual(h.current(),a.profiles.nakama);
});
test('preparation keeps the session locked and invalid envelopes refuse before any ZIP read',async()=>{
  const h=sessionHarness();let release,entered;
  const gate=new Promise(resolve=>{entered=resolve;});
  const pending=h.controller.restoreSnapshot(archive(),{prepare:async()=>{entered();await new Promise(resolve=>{release=resolve;});return projects.prepare([region('local_a')],h.adapter);}});
  await gate;assert.equal((await h.controller.switchProfile('nakama')).ok,false);assert.throws(()=>h.controller.exportSnapshot(),/切替/);release();assert.equal((await pending).ok,true);
  const invalid=sessionHarness();assert.equal((await invalid.controller.restoreSnapshot({...archive(),datasetId:'other'},{prepare:()=>projects.prepare([region('local_a')],invalid.adapter)})).ok,false);assert.deepEqual(invalid.calls,[]);
});
test('imported regions remain listed with correct counts after runtime data is released',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),mark=html.indexOf("const VERSION='planning-region-store-"),start=html.lastIndexOf('(function(global){',mark),end=html.indexOf("})(typeof window!=='undefined'?window:globalThis);",mark)+"})(typeof window!=='undefined'?window:globalThis);".length;
  const sandbox={TextEncoder,Uint8Array,PlanningMunicipalityImport:{verifyIdentity:async()=>true,encode:async()=>new Uint8Array([1])}};vm.createContext(sandbox);vm.runInContext(html.slice(start,end),sandbox);
  const store=sandbox.PlanningRegionStoreFactory.create({header:{defaultMunicipality:'umi'},catalog:[{key:'umi',label:'宇美町',stub:{},datasetSignature:'builtin'}],blobs:{umi:'unused'}});
  await store.registerImported({...region('local_a'),roadAcquisitionBbox:[130,33,131,34],facilities:[{id:'f'}]});store.releaseExcept(['umi']);
  const code=html.match(/importAdapter\.listRegions=\(\)=>[^\r\n]+/)[0];const scope={importAdapter:{},regionStore:store,municipalities:store.data.municipalities};vm.createContext(scope);vm.runInContext(code,scope);
  assert.deepEqual(JSON.parse(JSON.stringify(scope.importAdapter.listRegions())),[{key:'local_a',label:'local_a',stops:1,facilities:1}]);
});

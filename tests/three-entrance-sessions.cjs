'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sessions = require('../workspace-sessions.js');
const clone = value => JSON.parse(JSON.stringify(value));
function snapshot(label, region='umi') {
  const makeWork = name => ({format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:name,scenarios:[{id:'A',label,customStops:[]},{id:'B',label:label+' B',customStops:[{id:label+'-point',lat:33.7,lon:130.4}]},{id:'C',label:label+' C',customStops:[]}],params:{distance:300},learningRecord:{prediction:label+' prediction'},decisionNote:{reason:label+' reason'},viewPreferences:{workspaceAudience:'municipal',workspaceScreen:'map'}});
  return {current:makeWork(region),views:{umi:makeWork('umi'),nakama:makeWork('nakama')},historyByRegion:{umi:{past:[{label:label+' old'}],future:[]},nakama:{past:[],future:[{label:label+' redo'}]}},savedByRegion:{umi:label+'-saved',nakama:label+'-nakama-saved'},revision:4,dirty:true};
}
function harness(options={}) {
  let current=clone(options.initial || snapshot('regional'));
  const calls=[],notifications=[],memory=options.memory || new Map();
  const settings={ready:true,pristine:true,...options};
  const adapter={
    datasetId:'fixture-dataset',storageKey:'test-sessions',notify:value=>notifications.push(value),
    storage:{getItem:key=>memory.get(key)||null,setItem:(key,value)=>{if(settings.storageFails)throw Error('storage unavailable');memory.set(key,value);}},
    assertReady(){calls.push('assert');if(!settings.ready)throw Error(settings.blockReason || 'pending inputs');},
    capture(){calls.push('capture');return current;},
    async restore(value){calls.push('restore');if(settings.restoreHook)return settings.restoreHook(value,v=>{current=clone(v);});current=clone(value);},
    async initialize(profile){calls.push('initialize:'+profile);if(settings.initializeHook)return settings.initializeHook(profile,v=>{current=clone(v);});current=snapshot(profile,profile==='nakama'?'nakama':'umi');},
    begin(){calls.push('begin');},end(){calls.push('end');},
    isPristine(){return settings.pristine;},prepareArchive:async value=>{if(settings.prepareArchiveHook)await settings.prepareArchiveHook(value);},assertPersistable:value=>{if(settings.persistableHook)settings.persistableHook(value);},
    validateSnapshot(value){if(!value || !value.current || value.current.schemaVersion!==13 || !value.views || !value.historyByRegion || !value.savedByRegion)throw Error('invalid snapshot');}
  };
  const controller=sessions.create(adapter);
  return {controller,settings,calls,notifications,memory,current:()=>current,setCurrent:value=>{current=clone(value);}};
}

test('three profiles retain current and other-region works, history, saved fingerprints and unsaved edits independently',async()=>{
  const h=harness(),regional=clone(h.current());
  assert.equal(h.controller.getState().profile,'regional');
  assert.equal((await h.controller.switchProfile('learning')).ok,true);
  h.current().current.scenarios[1].customStops.push({id:'learn-second',lat:33.8,lon:130.5});
  h.current().current.learningRecord.prediction='学習だけの予想';
  h.current().views.nakama.scenarios[1].label='学習で開いた別地域';
  h.current().historyByRegion.umi.past.push({label:'learning undo'});
  h.current().savedByRegion.umi='learning-saved';h.current().revision=8;
  const learning=clone(h.current());
  assert.equal((await h.controller.switchProfile('nakama')).ok,true);
  assert.equal(h.current().current.municipalityKey,'nakama');
  h.current().current.decisionNote.reason='中間市だけの判断';
  const nakama=clone(h.current());
  await h.controller.switchProfile('regional');assert.deepEqual(h.current(),regional);
  await h.controller.switchProfile('learning');assert.deepEqual(h.current(),learning);
  await h.controller.switchProfile('nakama');assert.deepEqual(h.current(),nakama);
  assert.deepEqual(h.controller.getState().profiles.map(row=>row.id),['learning','regional','nakama','local']);
});

test('new-region work is separate from Nakama and regional research and restores with its archive',async()=>{
  const h=harness();await h.controller.switchProfile('nakama');const nakama=clone(h.current());
  await h.controller.switchProfile('local');h.current().current.municipalityKey='local_test';h.current().current.scenarios[0].label='new municipality';
  const local=clone(h.current());await h.controller.switchProfile('regional');await h.controller.switchProfile('local');assert.deepEqual(h.current(),local);
  await h.controller.switchProfile('nakama');assert.deepEqual(h.current(),nakama);
  const archive=h.controller.exportSnapshot(),restored=harness();assert.equal((await restored.controller.restoreSnapshot(archive)).ok,true);
  await restored.controller.switchProfile('local');assert.deepEqual(restored.current(),local);
});

test('snapshots crossing the adapter and exported archives have no mutable aliases',async()=>{
  const h=harness(),regional=clone(h.current());
  await h.controller.switchProfile('learning');
  const exported=h.controller.exportSnapshot();
  exported.profiles.regional.current.scenarios[0].label='changed outside';
  exported.profiles.learning.historyByRegion.umi.past.length=0;
  await h.controller.switchProfile('regional');assert.deepEqual(h.current(),regional);
  const second=h.controller.exportSnapshot();
  assert.notEqual(second.profiles.learning.historyByRegion.umi.past.length,0);
});

test('invalid profile and pending or busy work refuse before capture, initialization or mutation',async()=>{
  const h=harness(),before=clone(h.current());
  for(const profile of ['municipal','unknown','',null]) assert.equal((await h.controller.switchProfile(profile)).ok,false);
  assert.deepEqual(h.calls,[]);assert.deepEqual(h.current(),before);
  for(const reason of ['pending inputs','calculation busy','field import preview']) {
    h.settings.ready=false;h.settings.blockReason=reason;h.calls.length=0;
    const result=await h.controller.switchProfile('learning');
    assert.equal(result.ok,false);assert.match(result.reason,new RegExp(reason));
    assert.deepEqual(h.calls,['assert']);assert.deepEqual(h.current(),before);
  }
});

test('reselecting the active profile is a non-mutating no-op',async()=>{
  const h=harness(),before=clone(h.current());
  assert.deepEqual(await h.controller.switchProfile('regional'),{ok:true,profile:'regional',unchanged:true});
  assert.deepEqual(h.calls,[]);assert.deepEqual(h.current(),before);
});

test('a failed first region load rolls back every part of the active work',async()=>{
  const h=harness(),before=clone(h.current());
  h.settings.initializeHook=async(profile,set)=>{set(snapshot('partial', 'nakama'));throw Error('region load failed');};
  const result=await h.controller.switchProfile('nakama');
  assert.equal(result.ok,false);assert.match(result.reason,/region load failed/);
  assert.equal(h.controller.getState().profile,'regional');assert.equal(h.controller.getState().switching,false);
  assert.deepEqual(h.current(),before);assert.equal(h.calls.filter(call=>call==='end').length,1);
  assert.equal(h.controller.getState().profiles.find(row=>row.id==='nakama').initialized,false);
});

test('failure while restoring an existing profile leaves the source profile and saved target intact',async()=>{
  const h=harness();await h.controller.switchProfile('learning');const learning=clone(h.current());
  await h.controller.switchProfile('regional');const regional=clone(h.current());
  let failures=0;h.settings.restoreHook=async(value,set)=>{set(value);if(value.current.scenarios[0].label==='learning' && failures++===0)throw Error('restore failed');};
  assert.equal((await h.controller.switchProfile('learning')).ok,false);assert.deepEqual(h.current(),regional);
  assert.equal(h.controller.getState().profile,'regional');
  assert.equal((await h.controller.switchProfile('learning')).ok,true);assert.deepEqual(h.current(),learning);
});

test('concurrent profile changes and export cannot capture an in-progress transaction',async()=>{
  const h=harness();let release;
  h.settings.initializeHook=async(profile,set)=>{await new Promise(resolve=>{release=resolve;});set(snapshot(profile));};
  const pending=h.controller.switchProfile('learning');
  assert.equal(h.controller.getState().switching,true);
  assert.equal((await h.controller.switchProfile('nakama')).ok,false);
  assert.throws(()=>h.controller.exportSnapshot(),/切替/);
  release();assert.equal((await pending).ok,true);
  assert.equal(h.controller.getState().profile,'learning');assert.equal(h.controller.getState().switching,false);
});

test('explicit checkpoint restores active and inactive profile works on a pristine page',async()=>{
  const original=harness();await original.controller.switchProfile('learning');
  original.current().current.learningRecord.prediction='持ち出す予想';
  await original.controller.switchProfile('nakama');original.current().dirty=false;
  const expected=original.controller.exportSnapshot();assert.equal(original.controller.persist().ok,true);
  const restored=harness({memory:original.memory});const startup=clone(restored.current());
  assert.equal((await restored.controller.restorePersisted()).ok,true);
  assert.equal(restored.controller.getState().profile,'nakama');assert.equal(restored.controller.getState().hasStartupBackup,true);
  assert.deepEqual(restored.current(),expected.profiles.nakama);
  assert.deepEqual(restored.controller.exportSnapshot().startupBackup,startup);
  await restored.controller.switchProfile('learning');assert.deepEqual(restored.current(),expected.profiles.learning);
  await restored.controller.switchProfile('regional');assert.deepEqual(restored.current(),expected.profiles.regional);
});

test('archive version, dataset, profile and snapshot errors never replace startup work',async()=>{
  const source=harness();const valid=source.controller.exportSnapshot();
  const invalid=[{...valid,version:2},{...valid,datasetId:'other'},{...valid,activeProfile:'unknown'},{...valid,profiles:{...valid.profiles,foreign:snapshot('foreign')}},{...valid,profiles:{regional:{current:{schemaVersion:13}}}}];
  for(const archive of invalid){const h=harness(),before=clone(h.current());assert.equal((await h.controller.restoreSnapshot(archive)).ok,false);assert.deepEqual(h.current(),before);assert.equal(h.calls.includes('begin'),false);}
});

test('restore refuses both dirty startup and work begun in this page without overwriting either',async()=>{
  const archive=harness().controller.exportSnapshot();
  const dirty=harness({pristine:false}),before=clone(dirty.current());
  assert.equal((await dirty.controller.restoreSnapshot(archive)).ok,false);assert.deepEqual(dirty.current(),before);
  const used=harness();await used.controller.switchProfile('learning');const learning=clone(used.current());
  assert.equal((await used.controller.restoreSnapshot(archive)).ok,false);assert.deepEqual(used.current(),learning);
});

test('checkpoint storage failure and malformed persisted JSON preserve live work',async()=>{
  const h=harness({storageFails:true}),before=clone(h.current());
  assert.equal(h.controller.persist().ok,false);assert.deepEqual(h.current(),before);assert.equal(h.controller.getState().lastSavedAt,null);
  h.memory.set('test-sessions','{not json');assert.equal((await h.controller.restorePersisted()).ok,false);assert.deepEqual(h.current(),before);
});

test('readiness checks report busy or pending work without capturing, persisting or changing profile',()=>{
  const h=harness(),before=clone(h.current());
  assert.equal(h.controller.checkReady().ok,true);assert.deepEqual(h.calls,['assert']);
  h.calls.length=0;h.settings.ready=false;h.settings.blockReason='pending edits';
  const result=h.controller.checkReady();assert.equal(result.ok,false);assert.match(result.reason,/pending edits/);
  assert.deepEqual(h.calls,['assert']);assert.deepEqual(h.current(),before);assert.equal(h.memory.size,0);assert.equal(h.notifications.length,0);assert.equal(h.controller.getState().profile,'regional');
});



test('failed target load plus failed rollback exports the last good source snapshot without recapturing damaged state',async()=>{
  const h=harness(),before=clone(h.current());
  h.settings.initializeHook=async(profile,set)=>{set(snapshot('damaged target'));throw Error('target failed');};
  h.settings.restoreHook=async(value,set)=>{set(snapshot('damaged rollback'));throw Error('rollback failed');};
  assert.equal((await h.controller.switchProfile('learning')).ok,false);
  assert.equal(h.controller.getState().recoveryRequired,true);assert.equal(h.controller.checkReady().ok,false);
  h.calls.length=0;
  const archive=h.controller.exportSnapshot();assert.deepEqual(archive.profiles.regional,before);assert.equal(h.calls.includes('capture'),false);
  assert.equal(h.controller.persist().ok,true);assert.deepEqual(JSON.parse(h.memory.get('test-sessions')).profiles.regional,before);
  assert.equal((await h.controller.switchProfile('nakama')).ok,false);
});

test('failed archive restore plus failed rollback preserves the original startup work in the recovery export',async()=>{
  const source=harness();await source.controller.switchProfile('learning');const archive=source.controller.exportSnapshot();
  const h=harness(),before=clone(h.current());
  h.settings.restoreHook=async(value,set)=>{set(snapshot('incomplete'));throw Error('restore unavailable');};
  assert.equal((await h.controller.restoreSnapshot(archive)).ok,false);
  assert.equal(h.controller.getState().recoveryRequired,true);
  const recovery=h.controller.exportSnapshot();assert.deepEqual(recovery.profiles.regional,before);assert.deepEqual(recovery.startupBackup,before);
});

test('archive preflight and persistence eligibility failures leave the current work and prior checkpoint unchanged',async()=>{
  const archive=harness().controller.exportSnapshot();const h=harness(),before=clone(h.current());
  h.settings.prepareArchiveHook=async()=>{throw Error('missing region data');};
  assert.equal((await h.controller.restoreSnapshot(archive)).ok,false);assert.deepEqual(h.current(),before);assert.equal(h.controller.getState().recoveryRequired,false);
  h.memory.set('test-sessions','previous checkpoint');h.settings.persistableHook=()=>{throw Error('imported region package required');};
  assert.equal(h.controller.persist().ok,false);assert.equal(h.memory.get('test-sessions'),'previous checkpoint');assert.deepEqual(h.current(),before);
});

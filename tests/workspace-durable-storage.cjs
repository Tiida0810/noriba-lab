const test=require('node:test');
const assert=require('node:assert/strict');
const Sessions=require('../workspace-sessions.js');
const clone=x=>JSON.parse(JSON.stringify(x));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function harness(size=2*1024*1024+100){
  let current={current:{municipalityKey:'nakama',schemaVersion:13,exportedAt:'generated',text:'x'.repeat(size)},historyByRegion:{nakama:{past:[{reason:'履歴を保持'}],future:[],current:{reason:'現在'}}},views:{},savedByRegion:{}};
  const values=new Map(),records=new Map();let failWrite=false,failPointer=false,waitWrite=null,reads=0,writeCount=0;
  const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>{if(failPointer)throw Error('localStorage quota');values.set(k,v);}};
  const checkpoints={write:async row=>{writeCount++;if(waitWrite)await waitWrite.promise;if(failWrite)throw Error('IndexedDB quota');records.set(row.id,clone(row));},read:async id=>{reads++;return records.get(id);},remove:async id=>{records.delete(id);}};
  const adapter={datasetId:'dataset',storageKey:'workspace-key',storage,checkpointStore:checkpoints,assertReady(){},capture:()=>current,restore:value=>{current=clone(value);},initialize:key=>{current={current:{municipalityKey:key},historyByRegion:{},views:{},savedByRegion:{}};},validateSnapshot:s=>{if(!s.current||!s.historyByRegion)throw Error('invalid snapshot');},persistenceToken:()=>JSON.stringify(current)};
  return {controller:Sessions.create(adapter),fresh:()=>Sessions.create(adapter),values,records,adapter,get current(){return current;},set current(value){current=value;},get writes(){return writeCount;},get reads(){return reads;},set failWrite(value){failWrite=value;},set failPointer(value){failPointer=value;},set wait(value){waitWrite=value;}};
}
test('small archives retain the legacy synchronous JSON path and restoration format',async()=>{
  const h=harness(100);assert.equal((await h.controller.persistDurable()).ok,true);assert.equal(h.writes,0);
  const raw=JSON.parse(h.values.get('workspace-key'));assert.equal(raw.format,Sessions.format);const before=clone(h.current);h.current={current:{municipalityKey:'umi'},historyByRegion:{}};
  assert.equal((await h.fresh().restorePersisted()).ok,true);assert.deepEqual(h.current,before);
});
test('large work preserves the complete history through an IndexedDB checkpoint and small reference',async()=>{
  const h=harness(),before=clone(h.current),result=await h.controller.persistDurable();
  assert.equal(result.ok,true);assert.equal(result.storage,'indexeddb');assert.equal(h.records.size,1);assert(h.values.get('workspace-key').length<1000);assert.equal(h.controller.getState().hasPersisted,true);
  const ref=JSON.parse(h.values.get('workspace-key'));assert.equal(ref.format,'noriba-workspace-checkpoint');assert(h.records.get(ref.checkpointId).text.includes('履歴を保持'));
  h.current={current:{municipalityKey:'umi'},historyByRegion:{}};assert.equal((await h.fresh().restorePersisted()).ok,true);assert.deepEqual(h.current,before);
});
test('write failure leaves the previous pointer and checkpoint intact',async()=>{
  const h=harness();await h.controller.persistDurable();const old=h.values.get('workspace-key'),ids=[...h.records.keys()];h.current.current.text+='new';h.failWrite=true;
  const result=await h.controller.persistDurable();assert.equal(result.ok,false);assert.match(result.reason,/IndexedDB quota/);assert.equal(h.values.get('workspace-key'),old);assert.deepEqual([...h.records.keys()],ids);assert.equal(h.controller.getState().saving,false);
});
test('failed reference publication discards only the new checkpoint',async()=>{
  const h=harness();await h.controller.persistDurable();const old=h.values.get('workspace-key'),ids=[...h.records.keys()];h.current.current.text+='new';h.failPointer=true;
  const result=await h.controller.persistDurable();assert.equal(result.ok,false);assert.match(result.reason,/localStorage quota/);assert.equal(h.values.get('workspace-key'),old);assert.deepEqual([...h.records.keys()],ids);
});
test('publishing a replacement retains content and keeps the previous checkpoint readable by another tab',async()=>{
  const h=harness();await h.controller.persistDurable();const oldId=JSON.parse(h.values.get('workspace-key')).checkpointId;
  h.current.historyByRegion.nakama.past.push({reason:'追加の履歴'});assert.equal((await h.controller.persistDurable()).ok,true);
  const next=JSON.parse(h.values.get('workspace-key'));assert.notEqual(next.checkpointId,oldId);assert.equal(h.records.size,2);assert(h.records.has(oldId));assert(h.records.get(next.checkpointId).text.includes('追加の履歴'));
});
test('while saving, competing saves, restoration, and entrance switches are rejected',async()=>{
  const h=harness(),wait=deferred();h.wait=wait;const saving=h.controller.persistDurable();assert.equal(h.controller.getState().saving,true);
  assert.equal(h.controller.checkReady().ok,false);assert.equal(h.controller.persist().ok,false);assert.equal((await h.controller.persistDurable()).ok,false);assert.equal((await h.controller.switchProfile('learning')).ok,false);assert.equal((await h.controller.restorePersisted()).ok,false);assert.throws(()=>h.controller.exportSnapshot(),/保存/);
  wait.resolve();assert.equal((await saving).ok,true);assert.equal(h.controller.getState().saving,false);assert.equal(h.controller.getState().profile,'regional');
});
test('an in-flight work change cannot publish a stale checkpoint',async()=>{
  const h=harness(),wait=deferred();h.wait=wait;const saving=h.controller.persistDurable();h.current.historyByRegion.nakama.past.push({reason:'並行変更'});wait.resolve();
  const result=await saving;assert.equal(result.ok,false);assert.match(result.reason,/保存中に作業/);assert.equal(h.records.size,0);assert.equal(h.values.has('workspace-key'),false);
});
test('an externally changed reference is never overwritten by an in-flight save',async()=>{
  const h=harness(),wait=deferred();h.wait=wait;const saving=h.controller.persistDurable();h.values.set('workspace-key','external-work');wait.resolve();
  const result=await saving;assert.equal(result.ok,false);assert.match(result.reason,/別のタブ/);assert.equal(h.values.get('workspace-key'),'external-work');assert.equal(h.records.size,0);
});
test('missing, corrupt or foreign checkpoint references fail without replacing current work',async()=>{
  for(const mode of ['missing','corrupt','foreign']){
    const h=harness();await h.controller.persistDurable();const ref=JSON.parse(h.values.get('workspace-key')),before=clone(h.current);
    if(mode==='missing')h.records.delete(ref.checkpointId);
    if(mode==='corrupt')h.records.get(ref.checkpointId).text='{}';
    if(mode==='foreign'){ref.datasetId='other';h.values.set('workspace-key',JSON.stringify(ref));}
    const result=await h.fresh().restorePersisted();assert.equal(result.ok,false);assert.deepEqual(h.current,before);
  }
});
test('archives exceeding 50 MiB fail before any checkpoint or reference is written',async()=>{
  const h=harness(0);h.current.current.text='界'.repeat(18*1024*1024);
  const result=await h.controller.persistDurable();assert.equal(result.ok,false);assert.match(result.reason,/50MiB/);assert.equal(h.writes,0);assert.equal(h.values.size,0);
});

test('two durable writers serialize final reference publication with Web Locks',async()=>{
  for(const size of [100,2*1024*1024+100]){
    const h=harness(size);let tail=Promise.resolve(),lockCalls=0;
    const locks={request:(name,options,action)=>{lockCalls++;assert.equal(name,'noriba-workspace-write:workspace-key');assert.equal(options.mode,'exclusive');const result=tail.then(action);tail=result.catch(()=>{});return result;}};
    h.adapter.locks=locks;
    const first=Sessions.create(h.adapter),second=Sessions.create(h.adapter);
    const results=await Promise.all([first.persistDurable(),second.persistDurable()]);
    assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.filter(r=>!r.ok).length,1);assert.match(results.find(r=>!r.ok).reason,/別のタブ/);assert.equal(lockCalls,2);
    if(size>100)assert.equal(h.records.size,1);
  }
});

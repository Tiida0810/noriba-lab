(function(global){
  'use strict';
  const PROFILES=Object.freeze(['learning','regional','nakama','local']);
  const FORMAT='noriba-workspace-sessions',VERSION=1,MAX_STORAGE_CHARS=2*1024*1024;
  const POINTER_FORMAT='noriba-workspace-checkpoint',DB_NAME='noriba-workspace-checkpoints-v1',STORE_NAME='archives',MAX_ARCHIVE_BYTES=50*1024*1024;
  const copy=value=>JSON.parse(JSON.stringify(value));
  let checkpointSequence=0;
  const checkpointId=()=>global.crypto&&typeof global.crypto.randomUUID==='function'?global.crypto.randomUUID():Date.now().toString(36)+'-'+(++checkpointSequence)+'-'+Math.random().toString(36).slice(2);
  function nativeCheckpointStore(){
    function open(){return new Promise((resolve,reject)=>{
      if(!global.indexedDB){reject(Error('このブラウザでは大きな作業の保存を利用できません。入口別作業ファイルを保存してください。'));return;}
      let settled=false;const request=global.indexedDB.open(DB_NAME,1);
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE_NAME))request.result.createObjectStore(STORE_NAME,{keyPath:'id'});};
      request.onsuccess=()=>{if(settled){request.result.close();return;}settled=true;resolve(request.result);};
      request.onerror=()=>{settled=true;reject(request.error||Error('作業保存用データベースを開けませんでした。'));};
      request.onblocked=()=>{settled=true;reject(Error('作業保存用データベースが使用中です。他のタブを確認してから再試行してください。'));};
    });}
    async function transact(mode,operation){const db=await open();try{return await new Promise((resolve,reject)=>{let request;const tx=db.transaction(STORE_NAME,mode);try{request=operation(tx.objectStore(STORE_NAME));}catch(error){tx.abort();reject(error);return;}tx.oncomplete=()=>resolve(request&&request.result);tx.onerror=()=>reject(tx.error||request&&request.error||Error('作業の端末保存に失敗しました。'));tx.onabort=()=>reject(tx.error||request&&request.error||Error('作業の端末保存が中止されました。'));});}finally{db.close();}}
    return {write:record=>transact('readwrite',store=>store.add(record)),read:id=>transact('readonly',store=>store.get(id)),remove:id=>transact('readwrite',store=>store.delete(id))};
  }
  function create(adapter){
    if(!adapter||!['assertReady','capture','restore','initialize'].every(k=>typeof adapter[k]==='function'))throw Error('入口の作業保存を準備できません。');
    let profile='regional',switching=false,saving=false,used=false,lastSavedAt=null,lastError='',startupBackup=null,recoveryRequired=false;
    let profiles=Object.create(null);
    const reason=error=>error&&error.message||String(error);
    const storage=()=>typeof adapter.storage==='function'?adapter.storage():adapter.storage;
    const storageKey=adapter.storageKey||'noriba-workspace-sessions-v1';
    const checkpoints=adapter.checkpointStore||nativeCheckpointStore();
    function notify(){if(adapter.notify)adapter.notify(getState());}
    function getState(){
      let hasPersisted=false;try{hasPersisted=!!(storage()&&storage().getItem(storageKey));}catch(_){}
      return {version:VERSION,profile,switching,saving,profiles:PROFILES.map(id=>({id,initialized:id===profile||!!profiles[id],municipalityKey:profiles[id]&&profiles[id].current&&profiles[id].current.municipalityKey||null})),lastSavedAt,lastError,hasPersisted,hasStartupBackup:!!startupBackup,recoveryRequired};
    }
    function fail(error){lastError=reason(error);notify();return {ok:false,profile,reason:lastError};}
    function checkReady(){
      if(saving)return {ok:false,profile,reason:'作業をこのブラウザへ保存しています。完了までお待ちください。'};
      if(recoveryRequired)return {ok:false,profile,reason:'元の画面を復元できませんでした。保持している入口別作業を保存し、新しい画面で開いてください。'};
      if(switching)return {ok:false,profile,reason:'入口の作業を切り替えています。完了までお待ちください。'};
      try{adapter.assertReady();return {ok:true,profile};}catch(error){return {ok:false,profile,reason:reason(error)};}
    }
    function capture(){return copy(adapter.capture());}
    async function switchProfile(next){
      if(saving)return fail(Error('保存が完了してから入口を切り替えてください。'));
      if(recoveryRequired)return fail(Error('保持している入口別作業を保存し、新しい画面で開いてください。'));
      if(!PROFILES.includes(next))return fail(Error('作業する目的を入口から選んでください。'));
      if(switching)return fail(Error('入口の作業を切り替えています。完了までお待ちください。'));
      if(next===profile)return {ok:true,profile,unchanged:true};
      let previous;
      try{adapter.assertReady();previous=capture();}catch(error){return fail(error);}
      const previousProfile=profile;profiles[previousProfile]=previous;
      switching=true;lastError='';notify();
      try{
        if(adapter.begin)adapter.begin();
        if(profiles[next])await adapter.restore(copy(profiles[next]));
        else await adapter.initialize(next);
        const nextSnapshot=capture();
        profile=next;profiles[next]=nextSnapshot;used=true;
        return {ok:true,profile,initialized:true};
      }catch(error){
        let rollbackError=null;
        try{await adapter.restore(copy(previous));}catch(rollback){rollbackError=rollback;}
        profile=previousProfile;recoveryRequired=!!rollbackError;
        return fail(Error(reason(error)+(rollbackError?' 元の作業を画面へ戻せませんでした。入口別の作業はメモリーに保持しています。保存して再読込してください。':' 元の入口と作業を保持しています。')));
      }finally{switching=false;if(adapter.end)adapter.end();notify();}
    }
    function exportSnapshot(){
      if(saving)throw Error('保存が完了してから作業ファイルを作成してください。');
      if(switching)throw Error('入口の切替が終わってから保存してください。');
      if(!recoveryRequired)adapter.assertReady();
      const saved=recoveryRequired?{...profiles}:{...profiles,[profile]:capture()};
      return copy({format:FORMAT,version:VERSION,datasetId:adapter.datasetId||'',activeProfile:profile,savedAt:new Date().toISOString(),profiles:saved,...(startupBackup?{startupBackup}: {})});
    }
    function persist(){
      try{
        const archive=exportSnapshot();if(adapter.assertPersistable)adapter.assertPersistable(archive);const text=JSON.stringify(archive);
        if(text.length>MAX_STORAGE_CHARS)throw Error('入口別の作業が端末保存の上限を超えました。入口別作業ファイルへ保存してください。');
        if(!storage())throw Error('この端末では入口別の保存を利用できません。入口別作業ファイルへ保存してください。');
        storage().setItem(storageKey,text);lastSavedAt=archive.savedAt;lastError='';notify();return {ok:true,savedAt:lastSavedAt,characters:text.length};
      }catch(error){return fail(error);}
    }
    function persistenceToken(){
      if(adapter.persistenceToken)return String(adapter.persistenceToken());
      const snapshot=capture();if(snapshot.current)delete snapshot.current.exportedAt;return JSON.stringify(snapshot);
    }
    function pointer(raw){
      if(!raw||raw.format!==POINTER_FORMAT||raw.version!==1||raw.datasetId!==(adapter.datasetId||'')||raw.storageKey!==storageKey||typeof raw.checkpointId!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(raw.checkpointId)||!Number.isInteger(raw.characters)||raw.characters<1||raw.characters>MAX_ARCHIVE_BYTES||typeof raw.savedAt!=='string')throw Error('保存した作業の参照情報を確認できません。入口別作業ファイルから復元してください。');
      return raw;
    }
    async function discardCheckpoint(id){if(!id)return;try{await checkpoints.remove(id);}catch(_){} }
    async function persistDurable(){
      if(saving)return fail(Error('作業を保存中です。完了までお待ちください。'));
      let archive,text,bytes,token,store,previous;
      try{
        archive=exportSnapshot();if(adapter.assertPersistable)adapter.assertPersistable(archive);text=JSON.stringify(archive);
        bytes=new TextEncoder().encode(text).byteLength;if(bytes>MAX_ARCHIVE_BYTES)throw Error('入口別の保存データが50MiBを超えています。作業ファイルで保管してください。履歴は削除していません。');
        store=storage();if(!store)throw Error('この端末では入口別の保存を利用できません。');
        token=persistenceToken();previous=store.getItem(storageKey);
      }catch(error){return fail(error);}
      saving=true;lastError='';
      const id=checkpointId(),large=text.length>MAX_STORAGE_CHARS;let written=false,committed=false;
      async function publish(value){
        const action=()=>{
          if(token!==persistenceToken())throw Error('保存中に作業が変わったため保存を中止しました。現在の作業を確認してもう一度保存してください。');
          if(store.getItem(storageKey)!==previous)throw Error('別のタブ等で保存内容が変わりました。上書きせずに停止しました。');
          store.setItem(storageKey,value);committed=true;
        };
        const locks=adapter.locks||global.navigator&&global.navigator.locks;
        if(locks&&typeof locks.request==='function')await locks.request('noriba-workspace-write:'+storageKey,{mode:'exclusive'},async()=>action());
        else action();
      }
      try{
        notify();
        if(large){
          await checkpoints.write({id,storageKey,datasetId:adapter.datasetId||'',savedAt:archive.savedAt,text});written=true;
          const reference={format:POINTER_FORMAT,version:1,datasetId:adapter.datasetId||'',storageKey,checkpointId:id,savedAt:archive.savedAt,characters:text.length};
          await publish(JSON.stringify(reference));
        }else await publish(text);
        lastSavedAt=archive.savedAt;lastError='';
        // Keep earlier published checkpoints: another tab may already be reading an old reference.
        return {ok:true,savedAt:lastSavedAt,characters:text.length,bytes,storage:large?'indexeddb':'localstorage'};
      }catch(error){if(written&&!committed)await discardCheckpoint(id);return fail(error);}
      finally{saving=false;notify();}
    }
    function validateEnvelope(raw){
      if(!raw||raw.format!==FORMAT||raw.version!==VERSION||raw.datasetId!==(adapter.datasetId||'')||!PROFILES.includes(raw.activeProfile)||!raw.profiles||Array.isArray(raw.profiles)||!raw.profiles[raw.activeProfile]||Object.keys(raw.profiles).some(k=>!PROFILES.includes(k)))throw Error('このアプリのデータ版に対応する入口別作業を選んでください。');
      return copy(raw);
    }
    function validateArchive(raw){
      const archive=validateEnvelope(raw);
      for(const value of Object.values(archive.profiles)){if(adapter.validateSnapshot)adapter.validateSnapshot(value);else if(!value||typeof value!=='object')throw Error('入口別の作業内容を確認してください。');}
      return archive;
    }
    async function restoreSnapshot(raw,options={}){
      if(saving)return fail(Error('保存が完了してから別の作業を開いてください。'));
      if(switching)return fail(Error('入口の切替が終わってから開いてください。'));
      if(used||Object.keys(profiles).length||adapter.isPristine&& !adapter.isPristine())return fail(Error('このページで始めた作業があります。入口別作業ファイルを保存し、新しく開いた画面で復元してください。'));
      let archive,previous,prepared=null;
      try{adapter.assertReady();archive=options.prepare?validateEnvelope(raw):validateArchive(raw);previous=capture();}catch(error){return fail(error);}
      const previousProfile=profile;switching=true;lastError='';notify();
      try{
        if(adapter.begin)adapter.begin();
        if(options.prepare){prepared=await options.prepare();archive=validateArchive(archive);}
        if(adapter.prepareArchive)await adapter.prepareArchive(archive);
        await adapter.restore(copy(archive.profiles[archive.activeProfile]));
        if(prepared&&prepared.commit)await prepared.commit();
        startupBackup=previous;profiles=Object.assign(Object.create(null),archive.profiles);profile=archive.activeProfile;used=true;lastSavedAt=archive.savedAt||null;
        return {ok:true,profile,restored:true};
      }catch(error){
        let rollbackError=null,preparationError=null;try{await adapter.restore(copy(previous));}catch(rollback){rollbackError=rollback;}
        if(prepared&&prepared.rollback&&!rollbackError){try{await prepared.rollback();}catch(rollback){preparationError=rollback;}}
        profile=previousProfile;recoveryRequired=!!rollbackError;
        if(rollbackError){profiles[previousProfile]=previous;startupBackup=previous;}
        return fail(Error(reason(error)+(rollbackError?' 元の作業を画面へ戻せませんでした。正常な入口別作業を保持しています。保存して新しい画面で開いてください。':preparationError?' 元の作業は保持していますが、復元用に追加した一部の地域資料を取り消せませんでした。':'')));
      }finally{switching=false;if(adapter.end)adapter.end();notify();}
    }
    async function restorePersisted(){
      if(saving)return fail(Error('保存が完了してから前回の作業を開いてください。'));
      let raw;try{
        const text=storage()&&storage().getItem(storageKey);if(!text)throw Error('このデータ版の入口別保存はありません。');raw=JSON.parse(text);
        if(raw&&raw.format===POINTER_FORMAT){
          const ref=pointer(raw),saved=await checkpoints.read(ref.checkpointId);
          if(!saved||saved.id!==ref.checkpointId||saved.storageKey!==storageKey||saved.datasetId!==(adapter.datasetId||'')||saved.savedAt!==ref.savedAt||typeof saved.text!=='string'||saved.text.length!==ref.characters||new TextEncoder().encode(saved.text).byteLength>MAX_ARCHIVE_BYTES)throw Error('前回の作業データを読み出せませんでした。保存ファイルから復元してください。');
          raw=JSON.parse(saved.text);if(raw.savedAt!==ref.savedAt)throw Error('前回作業と参照情報の日時が一致しません。');
        }
      }catch(error){return fail(error);}
      return restoreSnapshot(raw);
    }
    return Object.freeze({switchProfile,checkReady,getState,persist,persistDurable,restorePersisted,restoreSnapshot,exportSnapshot,profiles:PROFILES});
  }
  const api=Object.freeze({create,profiles:PROFILES,format:FORMAT,version:VERSION});
  global.WorkspaceSessions=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

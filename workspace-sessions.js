(function(global){
  'use strict';
  const PROFILES=Object.freeze(['learning','regional','nakama','local']);
  const FORMAT='noriba-workspace-sessions',VERSION=1,MAX_STORAGE_CHARS=2*1024*1024;
  const copy=value=>JSON.parse(JSON.stringify(value));
  function create(adapter){
    if(!adapter||!['assertReady','capture','restore','initialize'].every(k=>typeof adapter[k]==='function'))throw Error('入口の作業保存を準備できません。');
    let profile='regional',switching=false,used=false,lastSavedAt=null,lastError='',startupBackup=null,recoveryRequired=false;
    let profiles=Object.create(null);
    const reason=error=>error&&error.message||String(error);
    const storage=()=>typeof adapter.storage==='function'?adapter.storage():adapter.storage;
    const storageKey=adapter.storageKey||'noriba-workspace-sessions-v1';
    function notify(){if(adapter.notify)adapter.notify(getState());}
    function getState(){
      let hasPersisted=false;try{hasPersisted=!!(storage()&&storage().getItem(storageKey));}catch(_){}
      return {version:VERSION,profile,switching,profiles:PROFILES.map(id=>({id,initialized:id===profile||!!profiles[id],municipalityKey:profiles[id]&&profiles[id].current&&profiles[id].current.municipalityKey||null})),lastSavedAt,lastError,hasPersisted,hasStartupBackup:!!startupBackup,recoveryRequired};
    }
    function fail(error){lastError=reason(error);notify();return {ok:false,profile,reason:lastError};}
    function checkReady(){
      if(recoveryRequired)return {ok:false,profile,reason:'元の画面を復元できませんでした。保持している入口別作業を保存し、新しい画面で開いてください。'};
      if(switching)return {ok:false,profile,reason:'入口の作業を切り替えています。完了までお待ちください。'};
      try{adapter.assertReady();return {ok:true,profile};}catch(error){return {ok:false,profile,reason:reason(error)};}
    }
    function capture(){return copy(adapter.capture());}
    async function switchProfile(next){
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
      let raw;try{const text=storage()&&storage().getItem(storageKey);if(!text)throw Error('このデータ版の入口別保存はありません。');raw=JSON.parse(text);}catch(error){return fail(error);}
      return restoreSnapshot(raw);
    }
    return Object.freeze({switchProfile,checkReady,getState,persist,restorePersisted,restoreSnapshot,exportSnapshot,profiles:PROFILES});
  }
  const api=Object.freeze({create,profiles:PROFILES,format:FORMAT,version:VERSION});
  global.WorkspaceSessions=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

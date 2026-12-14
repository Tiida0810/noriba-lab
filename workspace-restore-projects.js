(function(global){
  'use strict';
  // Region ZIPs supply data only. The workspace archive, not the ZIP's work.json,
  // determines every profile's work. Registration remains reversible until commit.
  async function prepare(files,adapter){
    const list=Array.from(files||[]),parsed=new Map(),added=[],resourcesAdded=[];
    if(list.length>50)throw Error('地域ZIPは50ファイル以内で選んでください。');
    for(const file of list){
      const project=await adapter.parse(file),m=project&&project.municipality;
      if(!m||typeof m.key!=='string'||typeof m.datasetSignature!=='string')throw Error('地域ZIPの資料識別を確認できません。');
      const existing=parsed.get(m.key);
      if(existing&&existing.datasetSignature!==m.datasetSignature)throw Error('同じ地域の異なる資料版は同時に復元できません。');
      parsed.set(m.key,m);
    }
    let finished=false;
    async function rollback(){
      if(finished)return;
      const errors=[];
      for(const key of added.slice().reverse()){
        try{await adapter.remove(key);if(resourcesAdded.includes(key))adapter.unregisterResources(key);}
        catch(e){errors.push(e);}
      }
      // A resource shelf can have been absent for an already registered region.
      for(const key of resourcesAdded)if(!added.includes(key))try{adapter.unregisterResources(key);}catch(e){errors.push(e);}
      finished=true;if(adapter.refresh)adapter.refresh();
      if(errors.length)throw Error('復元用に追加した地域資料を取り消せませんでした：'+errors.map(e=>e.message).join(' / '));
    }
    try{
      for(const m of parsed.values()){
        const result=await adapter.register(m);if(result.added)added.push(m.key);
        if(adapter.registerResources&&!adapter.hasResources(m.key)){adapter.registerResources(m);resourcesAdded.push(m.key);}
      }
      return {keys:[...parsed.keys()],added:added.slice(),rollback,commit(){if(adapter.refresh)adapter.refresh();finished=true;}};
    }catch(error){
      try{await rollback();}catch(cleanup){throw Error(error.message+' '+cleanup.message);}
      throw error;
    }
  }
  const api=Object.freeze({prepare});global.WorkspaceRestoreProjects=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

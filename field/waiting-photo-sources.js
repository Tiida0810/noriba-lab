(function(global){
  'use strict';
  const copy=value=>JSON.parse(JSON.stringify(value));
  const text=value=>typeof value==='string'?value.trim():'';
  const service=value=>['のるーとなかま','のるーと中間'].includes(text(value));
  function sameStop(row,stop){return row&&text(row.municipality)===stop.municipality&&(stop.municipality==='中間市'&&service(stop.service)?service(row.service):text(row.service)===stop.service)&&String(row.mpId??row.id??'').trim()===stop.id;}
  function validDay(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
  function photoDay(photo,warn){
    const values=[];
    for(const value of [photo.photographedAt,photo.waitingArea?.photoDate]){
      if(value==null||value==='')continue;
      const day=typeof value==='string'?value.slice(0,10):'';
      if(validDay(day)&&(value===day||/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value))))values.push(day);
      else warn('写真の撮影日の形式を確認できないため、撮影日は引き継いでいません。');
    }
    if(new Set(values).size>1){warn('同じ写真の撮影日記録が一致しないため、撮影日は空欄にしています。');return '';}
    return values[0]||'';
  }
  function skipReason(row){
    if(row.active===false||row.archived===true)return '保管済み・無効の記録';
    if(row.prototype===true||row.planLink?.prototype===true)return '仮配置の記録';
    return '';
  }
  function reviewWarning(row){
    return row.locationReviewRequired===true||row.excludeFromNearby===true?'位置・現在の待つ場所は再確認が必要です。写真を範囲の編集候補として使えますが、地図の近隣案内や配置案の位置確認にはなりません。':'';
  }
  function joinWarnings(...values){return [...new Set(values.filter(Boolean))].join('\n');}
  // Opening without a version never upgrades an existing database. Abort the
  // upgrade transaction when the database does not exist, so no empty DB is made.
  async function readExisting(factory,name,storeName,keys){
    if(!factory||typeof factory.open!=='function')throw Error('この環境では端末の保存写真を読み取れません。');
    if(typeof factory.databases==='function'){
      const databases=await factory.databases();
      if(!databases.some(db=>db.name===name))return undefined;
    }
    return new Promise((resolve,reject)=>{
      let request,db,settled=false,missing=false,timer;
      const close=()=>{try{if(db)db.close();}catch(_){}};
      const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);close();error?reject(error):resolve(value);};
      timer=setTimeout(()=>finish(Error('端末写真の読取が完了しませんでした。保存先は変更していません。')),5000);
      try{request=factory.open(name);}catch(_){finish(Error('端末写真の保存先を開けませんでした。'));return;}
      request.onupgradeneeded=()=>{missing=true;db=request.result;try{request.transaction.abort();}catch(_){finish(Error('存在しない保存先の読取を中止できませんでした。'));return;}finish(null,undefined);};
      request.onerror=()=>finish(missing?null:Error('端末写真の保存先を開けませんでした。'),undefined);
      request.onblocked=()=>finish(Error('別の画面が写真の保存先を使用しています。閉じて再度読み込んでください。'));
      request.onsuccess=()=>{
        db=request.result;if(settled){close();return;}
        if(!db.objectStoreNames.contains(storeName)){finish(Error('端末写真の保存形式を読み取れません。保存先は変更していません。'));return;}
        let tx,result,index=0;
        try{
          tx=db.transaction(storeName,'readonly');const store=tx.objectStore(storeName);
          const get=()=>{const query=store.get(keys[index]);query.onerror=()=>finish(Error('保存済み写真を読み取れませんでした。'));query.onsuccess=()=>{result=query.result;if(result===undefined&&++index<keys.length)get();};};
          tx.oncomplete=()=>finish(null,result);
          tx.onerror=tx.onabort=()=>finish(Error('保存済み写真の読取に失敗しました。保存先は変更していません。'));
          get();
        }catch(_){finish(Error('保存済み写真の読取に失敗しました。保存先は変更していません。'));}
      };
    });
  }
  async function registeredRecords(options={}){
    const factory=options.indexedDB===undefined?global.indexedDB:options.indexedDB;
    const raw=await readExisting(factory,'field-capture-1','collections',['main']);
    if(raw===undefined)return [];
    const model=global.FieldCaptureModel;if(!model)throw Error('現地メモの検証部品を読み込めません。');
    return model.validateBundle(raw).entries.filter(entry=>entry.status==='registered'&&!skipReason(entry)).map(entry=>copy(entry.fields));
  }
  function create(options={}){
    const publicData=options.publicData,factory=options.indexedDB===undefined?global.indexedDB:options.indexedDB;
    async function list(input){
      const photos=[],warnings=[],seen=new Map();
      const warn=message=>{if(!warnings.includes(message))warnings.push(message);};
      const stop={municipality:text(input?.municipality),service:text(input?.service),id:String(input?.id??'').trim()};
      if(options.allowRegional ? !stop.municipality||!stop.service||!stop.id : stop.municipality!=='中間市'||!service(stop.service)||!/^\d{3}$/.test(stop.id)){warn('中間市の登録済みMPを選んでから写真を読み込んでください。');return {photos,warnings};}
      const escapedId=stop.id.replace(/[.*+?^{}()|[\]\\$]/g,'\\$&');
      const publicPattern=new RegExp('^public-data/photos/'+escapedId+'(?:-[0-9]+)?\\.(jpg|jpeg|png|webp)$','i');
      const relativePattern=new RegExp('^\\.\\./public-data/photos/'+escapedId+'(?:-[0-9]+)?\\.(jpg|jpeg|png|webp)$','i');
      function urlFor(raw,source){
        if(typeof raw!=='string'||/[\u0000-\u0020\u007f]/.test(raw))throw Error('写真URLの形式を確認できません。');
        if(source==='public'){
          if(!publicPattern.test(raw))throw Error('選択したMPの公開写真パスではありません。');
          return '../'+raw;
        }
        if(/^data:/i.test(raw)){
          if(!global.MPFieldRegistry?.safeMediaURL)throw Error('写真の検証部品を読み込めません。');
          return global.MPFieldRegistry.safeMediaURL(raw,'photo');
        }
        if(options.allowRegional)throw Error('この地域の写真は現地台帳内の画像データを使ってください。中間市の公開写真パスでは結び付けません。');
        if(publicPattern.test(raw))return '../'+raw;
        if(relativePattern.test(raw))return raw;
        let value,base;
        try{base=new URL('../public-data/photos/',global.location.href);value=new URL(raw,global.location.href);}catch(_){throw Error('同じサイトの公開写真パスを確認できません。');}
        const file=new RegExp('^'+escapedId+'(?:-[0-9]+)?\\.(jpg|jpeg|png|webp)$','i');
        if(!['https:','http:'].includes(value.protocol)||value.origin!==base.origin||value.username||value.password||value.search||value.hash||!value.pathname.startsWith(base.pathname)||!file.test(value.pathname.slice(base.pathname.length)))throw Error('外部URLや対応外の写真パスは自動読込しません。写真ファイルを選んでください。');
        return '../public-data/photos/'+value.pathname.slice(base.pathname.length);
      }
      function mediaFor(photo,url,name){
        const media={url,name,mime:url.startsWith('data:')?url.slice(5,url.indexOf(';')):({'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','webp':'image/webp'}[url.split('.').pop().toLowerCase()])};
        if(photo.capturePosition!=null){
          const p=photo.capturePosition;
          if(typeof p!=='object'||Array.isArray(p)||!((p.lat===null&&p.lon===null)||(Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180))||typeof p.observedAt!=='string'||p.observedAt!==''&&!validDay(p.observedAt)||typeof p.basis!=='string'||p.basis.length>500)throw Error('写真の位置記録を確認できないため、この写真は引き継いでいません。');
          media.capturePosition=copy({lat:p.lat,lon:p.lon,observedAt:p.observedAt,basis:p.basis});
        }
        if(photo.processingNote!==undefined){if(typeof photo.processingNote!=='string'||photo.processingNote.length>500)throw Error('写真の加工記録を読み取れません。');media.processingNote=photo.processingNote;}
        return media;
      }
      function add(raw,sourceLabel,source,id,sourceService,sourceRole='primary',warning=''){
        const photo=typeof raw==='string'?{url:raw}:raw;
        if(!photo||typeof photo!=='object'){warn(sourceLabel+'：写真の形式を読み取れません。');return;}
        try{
          const url=urlFor(photo.url,source),name=text(photo.name)||text(photo.caption)||'MP'+stop.id+'の登録写真';
          const role=['primary','additional'].includes(photo.role)?photo.role:sourceRole;
          const candidate={id,stopId:stop.id,url,name,sourceLabel,role,warning,photoDate:photoDay(photo,message=>warn(sourceLabel+'：'+message)),media:mediaFor(photo,url,name)};
          if(source==='local'&&(options.allowRegional?text(sourceService)===stop.service:service(sourceService)))candidate.media.sourceService=text(sourceService);
          const key=(candidate.media.sourceService||'public')+'\n'+url;
          let previous=seen.get(key);
          if(source==='public'){
            const matches=photos.filter(item=>item.url===url);
            if(matches.length===1)previous=matches[0];
            else if(matches.length>1)warn('同じ公開写真が複数のサービス名で保存されています。公開写真の候補は保存先未指定として分けています。元の台帳を更新する場合は、保存元サービス名のある候補を選んでください。');
          }
          if(previous){
            if(!previous.sourceLabel.includes(sourceLabel))previous.sourceLabel+=' / '+sourceLabel;
            previous.warning=joinWarnings(previous.warning,candidate.warning);
            if(previous.photoDate!==candidate.photoDate){previous.photoDate='';warn('同じ写真の撮影日が保存先によって異なるため、撮影日は空欄にしています。');}
            if(JSON.stringify(previous.media.capturePosition||null)!==JSON.stringify(candidate.media.capturePosition||null))warn('同じ写真の位置記録が保存先によって異なります。候補では先に表示した保存先の位置記録を保持しています。');
            return;
          }
          if(candidate.media.sourceService&&photos.some(item=>item.url===url&&item.media.sourceService&&item.media.sourceService!==candidate.media.sourceService))warn('同じ写真が旧名・現行名の両サービスにあります。候補を分けていますので、戻したい台帳の保存元サービス名を選んでください。');
          seen.set(key,candidate);photos.push(candidate);
        }catch(error){warn(sourceLabel+'：'+error.message);}
      }
      function recordPhotos(row,label,source,prefix,inheritedWarning=''){
        if(!sameStop(row,stop))return;
        const reason=skipReason(row);if(reason){warn(label+'：'+reason+'の写真は候補から除外しました。');return;}
        const warning=joinWarnings(inheritedWarning,reviewWarning(row));if(warning)warn(label+'：'+warning);
        const sourceService=text(row.service),photoLabel=label+'［'+sourceService+'］';
        if(row.photo)add(row.photo,photoLabel,source,prefix+'-0',sourceService,'primary',warning);
        if(row.additionalPhotos!==undefined&&!Array.isArray(row.additionalPhotos)){warn(label+'：追加写真の形式を読み取れません。');return;}
        (row.additionalPhotos||[]).forEach((photo,index)=>add(photo,photoLabel,source,prefix+'-'+(index+1),sourceService,'additional',warning));
      }
      if(options.getRecords){
        try{const records=await options.getRecords();if(!Array.isArray(records))throw Error('台帳形式を確認してください。');records.forEach((row,i)=>recordPhotos(row,'本体の現地台帳（作業中）','local','parent-'+i));}
        catch(error){warn('本体の現地台帳：'+error.message);}
      }
      const results=await Promise.allSettled([
        readExisting(factory,'mp-field-registry-1','workspaces',['main-v2','main']),
        readExisting(factory,'field-capture-1','collections',['main'])
      ]);
      const labels=['本体の現地台帳（この端末）','現地メモ・本登録（この端末）'];
      results.forEach((result,index)=>{
        if(result.status==='rejected'){warn(labels[index]+'：'+result.reason.message);return;}
        const raw=result.value;if(raw===undefined)return;
        if(index===0){
          if(!raw||![1,2].includes(raw.schemaVersion)||!Array.isArray(raw.records)||raw.records.length>5000){warn(labels[index]+'：保存データの形式を読み取れません。旧控えへ置き換えていません。');return;}
          raw.records.forEach((row,i)=>recordPhotos(row,labels[index],'local','registry-'+stop.id+'-'+i));
        }else{
          if(!raw||raw.format!=='noriba-field-capture'||raw.schemaVersion!==1||!Array.isArray(raw.entries)||raw.entries.length>500){warn(labels[index]+'：保存データの形式を読み取れません。');return;}
          raw.entries.forEach((entry,i)=>{
            if(!sameStop(entry?.fields,stop))return;
            if(entry.status!=='registered'){warn('現地メモ：仮登録・未確認の写真は除外しました。元の現地メモで確認して本登録してください。');return;}
            const reason=skipReason(entry);if(reason){warn(labels[index]+'：'+reason+'の写真は候補から除外しました。');return;}
            recordPhotos(entry.fields,labels[index],'local','capture-'+stop.id+'-'+i,reviewWarning(entry));
          });
        }
      });
      if(options.allowRegional) return {photos,warnings};
      if(!publicData||publicData.schemaVersion!==1||!Array.isArray(publicData.stops))warn('公開写真一覧の形式を読み取れません。');
      else publicData.stops.forEach((row,i)=>{
        if(String(row?.id??'')!==stop.id)return;
        if(row.municipality!==undefined&&text(row.municipality)!=='中間市'||row.service!==undefined&&!service(row.service))return;
        const reason=skipReason(row);if(reason){warn('公開写真：'+reason+'の写真は除外しました。');return;}
        const warning=reviewWarning(row);if(warning)warn('公開写真：'+warning);
        if(!Array.isArray(row.photos)){warn('公開写真：写真一覧の形式を読み取れません。');return;}
        row.photos.forEach((photo,j)=>add(photo,'公開収録写真','public','public-'+stop.id+'-'+i+'-'+j,undefined,j===0?'primary':'additional',warning));
      });
      return {photos,warnings};
    }
    return Object.freeze({list});
  }
  const api=Object.freeze({version:'1.0.0',create,registeredRecords});global.WaitingPhotoSources=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

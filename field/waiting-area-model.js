(function(global){
  'use strict';
  const MAX_BYTES=12*1024*1024, ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
  const copy=value=>JSON.parse(JSON.stringify(value));
  function object(value,label){if(!value||typeof value!=='object'||Array.isArray(value))throw Error(label+'の形式を確認してください。');return value;}
  function text(value,label,max=1000){if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw Error(label+'の形式を確認してください。');return value;}
  function day(value,label){text(value,label,10);if(value!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value))throw Error(label+'を確認してください。');return value;}
  function position(raw){object(raw,'参考位置');if(!Number.isFinite(raw.lat)||!Number.isFinite(raw.lon)||Math.abs(raw.lat)>90||Math.abs(raw.lon)>180)throw Error('参考位置を確認してください。');return {lat:raw.lat,lon:raw.lon,asOf:text(raw.asOf||'','位置資料の日付',80),basis:text(raw.basis||'','位置の根拠')};}
  function isNakama(raw){return raw?.municipality==='中間市'&&['のるーとなかま','のるーと中間'].includes(raw.service);}
  function keyOfStop(raw){if(isNakama(raw))return raw.id;return 'regional:'+JSON.stringify([raw.municipality,raw.service,raw.id]);}
  function normalizeStop(raw){object(raw,'乗り場');const regional=raw.regionKey!==undefined,id=text(raw.id,'MP番号',regional?160:80);if(!id.trim()||id!==id.trim()||/[\u0000-\u001f\u007f]/.test(id)||!regional&&!ID.test(id))throw Error('MP番号を確認してください。');if(!regional&&!isNakama(raw))throw Error('中間市の登録済みMPを選んでください。');const name=text(raw.name,'乗り場名',240);if(!name.trim())throw Error('乗り場名を確認してください。');const stop={municipality:regional?text(raw.municipality,'自治体名',120):'中間市',service:regional?text(raw.service,'サービス名',120):'のるーとなかま',id,name,referenceLocation:position(raw.referenceLocation)};
    if(regional){stop.regionKey=text(raw.regionKey,'地域キー',120);if(!stop.regionKey.trim()||!stop.municipality.trim()||!stop.service.trim())throw Error('地域・自治体・サービスを確認してください。');}
    if(isNakama(stop))stop.service='のるーとなかま';
    if(raw.planLink!==undefined){
      if(!regional||!global.MPFieldRegistry)throw Error('地域の対応付けを確認できません。');
      const linked=global.MPFieldRegistry.normalizeRecord({municipality:stop.municipality,service:stop.service,mpId:stop.id,name:stop.name,planLink:raw.planLink}).planLink;
      if(!linked||linked.municipalityKey!==stop.regionKey||linked.prototype)throw Error('地域の対応付けが一致しません。');stop.planLink=linked;
    }
    if(raw.positionNote!==undefined)stop.positionNote=text(raw.positionNote,'位置に関する注意',2000);
    if(raw.positionReviewRequired!==undefined){if(typeof raw.positionReviewRequired!=='boolean')throw Error('位置の確認状況を確認してください。');stop.positionReviewRequired=raw.positionReviewRequired;}
    return stop;
  }
  function catalog(raw){object(raw,'登録済みMP');if(raw.schemaVersion!==1||!Array.isArray(raw.stops)||raw.stops.length>5000)throw Error('登録済みMPの一覧を読み込めません。');const seen=new Set();return raw.stops.map(item=>{const source={municipality:'中間市',service:'のるーとなかま',id:String(item.id),name:item.name,referenceLocation:{lat:item.lat,lon:item.lon,asOf:raw.updatedAt||'',basis:item.coordinateBasis||'登録済み位置資料'}};for(const key of ['positionNote','positionReviewRequired'])if(item[key]!==undefined)source[key]=item[key];const stop=normalizeStop(source);if(seen.has(stop.id))throw Error('MP番号が重複しています。');seen.add(stop.id);return stop;});}
  function blank(stop){return {schemaVersion:1,kind:'noriba-waiting-photo',stop:normalizeStop(stop),photo:null,polygon:{points:[],closed:false,space:'normalized-photo'},photoDate:'',landmark:'',description:'',confirmation:'unconfirmed',confirmedBy:'',confirmedAt:'',confirmationSource:'',updatedAt:''};}
  function cross(a,b,c){return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);}
  function on(a,b,p){return Math.abs(cross(a,b,p))<1e-9&&p.x>=Math.min(a.x,b.x)-1e-9&&p.x<=Math.max(a.x,b.x)+1e-9&&p.y>=Math.min(a.y,b.y)-1e-9&&p.y<=Math.max(a.y,b.y)+1e-9;}
  function intersects(a,b,c,d){return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);}
  function validPolygon(points){
    if(!Array.isArray(points)||points.length<3||points.length>12||!points.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))return false;
    if(Math.abs(points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p.x*q.y-q.x*p.y;},0))/2<0.0002)return false;
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){if(j===i+1||i===0&&j===points.length-1)continue;if(intersects(points[i],points[(i+1)%points.length],points[j],points[(j+1)%points.length]))return false;}return true;
  }
  const PHOTO_METADATA=['name','mime','capturePosition','processingNote'];
  function photo(raw,stop){
    object(raw,'写真');const match=typeof raw.dataUrl==='string'&&raw.dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
    if(!match||raw.dataUrl.length>MAX_BYTES||match[2].length%4||!Number.isInteger(raw.width)||!Number.isInteger(raw.height)||raw.width<1||raw.height<1||raw.width>4096||raw.height>4096)throw Error('写真の形式・サイズを確認してください。');
    let bytes;try{bytes=global.atob(match[2]);}catch(_){throw Error('写真のデータを読み込めません。');}
    if(!(match[1]==='jpeg'?bytes.startsWith('\xff\xd8\xff'):match[1]==='png'?bytes.startsWith('\x89PNG\r\n\x1a\n'):bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WEBP'))throw Error('写真の形式が一致しません。');
    const out={dataUrl:raw.dataUrl,width:raw.width,height:raw.height};
    if(raw.sourceService!==undefined){if(!(stop?.regionKey&&!isNakama(stop)?raw.sourceService===stop.service:['のるーとなかま','のるーと中間'].includes(raw.sourceService)))throw Error('元の写真のサービス名を確認してください。');out.sourceService=raw.sourceService;}
    if(PHOTO_METADATA.some(key=>raw[key]!==undefined)){
      const C=global.MPFieldRegistry;if(!C)throw Error('写真台帳の検証部品を読み込めません。');
      const media={url:raw.dataUrl};for(const key of PHOTO_METADATA)if(raw[key]!==undefined)media[key]=raw[key];
      // Reuse the registry's media validation without importing the old photo's waiting area or evidence.
      const normalized=C.normalizeRecord({municipality:'中間市',service:'のるーとなかま',mpId:'photo-validation',name:'写真',photo:media}).photo;
      for(const key of PHOTO_METADATA)if(raw[key]!==undefined&&normalized[key]!==undefined)out[key]=copy(normalized[key]);
    }
    return out;
  }
  function validate(raw,stops){
    object(raw,'待つ範囲の記録');if(raw.schemaVersion!==1||raw.kind!=='noriba-waiting-photo')throw Error('待つ範囲の記録JSONを選んでください。');let stop=normalizeStop(raw.stop);
    if(stops){const found=stops.find(item=>keyOfStop(item)===keyOfStop(stop));if(!found)throw Error('このMPは登録済み地点の一覧にありません。');// The previous UI supplies its public catalog here. Keep newer linkage when reopening the same Nakama identity.
      stop=normalizeStop({...found,...(stop.regionKey!==undefined?{regionKey:stop.regionKey}:{}),...(stop.planLink!==undefined?{planLink:stop.planLink}:{})});}
    const out=blank(stop);out.photo=photo(raw.photo,stop);const p=object(raw.polygon,'待つ範囲');if(p.space!=='normalized-photo'||p.closed!==true||!validPolygon(p.points))throw Error('写真上に3〜12点の交差しない範囲を描き、範囲を閉じてください。');out.polygon={space:'normalized-photo',closed:true,points:p.points.map(q=>({x:q.x,y:q.y}))};
    for(const key of ['landmark','description','confirmedBy','confirmationSource'])out[key]=text(raw[key],key,['landmark','confirmedBy'].includes(key)?160:600);
    out.photoDate=day(raw.photoDate,'撮影日');out.confirmedAt=day(raw.confirmedAt,'確認日');
    if(!['unconfirmed','recorded'].includes(raw.confirmation))throw Error('確認状況を選んでください。');out.confirmation=raw.confirmation;
    if(out.confirmation==='recorded'&&(!out.confirmedBy.trim()||!out.confirmedAt||!out.confirmationSource.trim()))throw Error('確認相手・日付・回答を記録するか、候補・未確認を選んでください。');
    out.updatedAt=text(raw.updatedAt||'','保存日時',40);if(out.updatedAt&&!Number.isFinite(Date.parse(out.updatedAt)))throw Error('保存日時を確認してください。');
    if(new TextEncoder().encode(JSON.stringify(out)).length>MAX_BYTES)throw Error('記録は12MiB以内で保存してください。');return out;
  }
  function parse(source,stops){if(typeof source!=='string'||new TextEncoder().encode(source).length>MAX_BYTES)throw Error('記録JSONは12MiB以内です。');let raw;try{raw=JSON.parse(source.replace(/^\uFEFF/,''));}catch(_){throw Error('JSON形式の記録を選んでください。');}return validate(raw,stops);}
  function resetConfirmation(record){const out=copy(record);out.confirmation='unconfirmed';out.confirmedBy='';out.confirmedAt='';out.confirmationSource='';return out;}
  function toCapture(raw){const record=validate(raw),M=global.FieldCaptureModel;if(!M)throw Error('PC用の保存部品を読み込めません。');const area={polygon:record.polygon.points,photoDate:record.photoDate,landmark:record.landmark,description:record.description,confirmation:record.confirmation==='recorded'?'field':'unconfirmed',confirmedBy:record.confirmedBy,confirmedAt:record.confirmedAt,confirmedSource:record.confirmationSource};const loc=record.stop.referenceLocation;
    const media={url:record.photo.dataUrl,mime:record.photo.dataUrl.slice(5,record.photo.dataUrl.indexOf(';')),name:'MP'+record.stop.id+'-waiting.jpg',waitingArea:area};
    for(const key of PHOTO_METADATA)if(record.photo[key]!==undefined)media[key]=copy(record.photo[key]);
    const notes=[record.stop.positionNote,record.description].filter(Boolean).join('\n');
    let bundle=M.saveDraft(M.empty(),{municipality:record.stop.municipality,service:record.photo.sourceService||record.stop.service,mpId:record.stop.id,name:record.stop.name,lat:loc.lat,lon:loc.lon,coordinateBasis:loc.basis,confirmation:'unconfirmed',notes,observedAt:'',photo:media,additionalPhotos:[],video:null,...(record.stop.planLink?{planLink:copy(record.stop.planLink)}:{})});
    bundle=M.register(bundle,bundle.entries[0].id,{reviewed:true});return bundle;
  }
  const api=Object.freeze({version:'1.0.0',MAX_BYTES,catalog,normalizeStop,keyOfStop,isNakama,normalizePhoto:photo,blank,validate,parse,validPolygon,resetConfirmation,toCapture});global.WaitingAreaModel=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
global.MPFieldRegistry=require('../field/mp-field-registry.js');
global.location={href:'https://tiida0810.github.io/noriba-lab/field/waiting.html'};
const P=require('../field/waiting-photo-sources.js');
const publicData=JSON.parse(fs.readFileSync(path.join(__dirname,'../public-data/udc2026.json'),'utf8'));
const DATA='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1cAAAAASUVORK5CYII=';
const SECOND='data:image/jpeg;base64,/9j/2Q==';
const stop=(id='641',extra={})=>({municipality:'中間市',service:'のるーとなかま',id,...extra});
const row=(extra={})=>({municipality:'中間市',service:'のるーとなかま',mpId:'641',name:'中間南小学校',observedAt:'2026-10-01',photo:{url:DATA,name:'保存写真.png',mime:'image/png'},additionalPhotos:[],...extra});
const workspace=records=>({schemaVersion:2,records,updatedAt:''});
const bundle=entries=>({format:'noriba-field-capture',schemaVersion:1,revision:1,entries});
const entry=(fields,status='registered')=>({id:'entry',status,fields});
const emptyPublic={schemaVersion:1,stops:[]};
const singlePublic={schemaVersion:1,stops:[{id:'641',photos:[{url:'public-data/photos/641.jpg'}]}]};
function idb(values={},options={}){
  const state={opens:[],gets:[],transactions:[],aborts:0,closes:0,writes:0};
  const factory={open(name,...version){
    state.opens.push({name,version});const request={};
    queueMicrotask(()=>{
      if(options.openError){request.onerror?.();return;}
      const stores=values[name];
      const db={objectStoreNames:{contains:key=>!!stores&&Object.hasOwn(stores,key)},close(){state.closes++;},createObjectStore(){state.writes++;throw Error('must never create');},transaction(storeName,mode){
        state.transactions.push({name,storeName,mode});assert.equal(mode,'readonly');let pending=0;const tx={objectStore(){return {put(){state.writes++;throw Error('must never write');},delete(){state.writes++;throw Error('must never delete');},get(key){state.gets.push({name,key});pending++;const query={};queueMicrotask(()=>{
          if(options.readError){query.onerror?.();tx.onerror?.();return;}
          query.result=stores[storeName][key];query.onsuccess?.();pending--;if(!pending)queueMicrotask(()=>tx.oncomplete?.());
        });return query;}};}};return tx;
      }};
      request.result=db;
      if(!stores){request.transaction={abort(){state.aborts++;}};request.onupgradeneeded?.();request.onerror?.();return;}
      request.onsuccess?.();
    });return request;
  }};
  if(options.enumerate!==false)factory.databases=async()=>Object.keys(values).map(name=>({name,version:1}));
  return {factory,state};
}
const local=(main,notes)=>({'mp-field-registry-1':{workspaces:main},'field-capture-1':{collections:{main:notes??bundle([])}}});

test('公開カタログの写真を同じMPの安全な相対URLで返し、枚数を固定しない',async()=>{
  const db=idb(),adapter=P.create({publicData,indexedDB:db.factory});let count=0;
  for(const item of publicData.stops){const result=await adapter.list(stop(item.id));count+=result.photos.length;if(item.locationReviewRequired||item.excludeFromNearby)assert.match(result.warnings.join(''),/再確認/);else assert.deepEqual(result.warnings,[]);for(const p of result.photos){assert.equal(p.stopId,item.id);assert.match(p.url,new RegExp('^\\.\\./public-data/photos/'+item.id+'(?:-[0-9]+)?\\.(jpg|jpeg|png|webp)$'));assert.equal(p.photoDate,'');assert.equal(p.media.url,p.url);assert.equal(p.media.waitingArea,undefined);}}
  assert.equal(count,publicData.stops.reduce((sum,item)=>sum+(item.photos||[]).length,0));assert.equal(db.state.opens.length,0);assert.equal(db.state.writes,0);
});

test('追加15MPの公開写真31枚を同じMPの編集候補として返し、220の3枚を省略しない',async()=>{
  const db=idb(),adapter=P.create({publicData,indexedDB:db.factory}),ids=['208','209','210','220','221','222','223','224','225','226','227','228','238','239','240'];let total=0;
  for(const id of ids){const result=await adapter.list(stop(id));assert.equal(result.photos.length,id==='220'?3:2,id);assert.equal(new Set(result.photos.map(photo=>photo.url)).size,result.photos.length);for(const photo of result.photos){assert.equal(photo.stopId,id);assert.match(photo.url,new RegExp('^\\.\\./public-data/photos/'+id+'(?:-[0-9]+)?\\.jpg$'));}total+=result.photos.length;}
  assert.equal(total,31);assert.equal(db.state.opens.length,0);assert.equal(db.state.writes,0);
});

test('追加401〜429の58写真を元MPの編集候補として返し、別番号や撮影日を混ぜない',async()=>{
  const db=idb(),adapter=P.create({publicData,indexedDB:db.factory});let total=0;
  for(let number=401;number<=429;number++){
    const id=String(number),result=await adapter.list(stop(id));assert.equal(result.photos.length,2,id);
    assert.deepEqual(result.photos.map(photo=>photo.url),['../public-data/photos/'+id+'.jpg','../public-data/photos/'+id+'-02.jpg']);
    for(const photo of result.photos){assert.equal(photo.stopId,id);assert.equal(photo.photoDate,'');assert.equal(photo.media.url,photo.url);assert.equal(photo.media.waitingArea,undefined);}
    total+=result.photos.length;
  }
  assert.equal(total,58);assert.equal(db.state.writes,0);assert.equal(db.state.opens.length,0);
});

test('本体現行main-v2を読み、同番号の別自治体・別サービスを除外する',async()=>{
  const data=local({'main-v2':workspace([row(),row({municipality:'別市',photo:{url:SECOND}}),row({service:'別便',photo:{url:SECOND}})])}),before=JSON.stringify(data),db=idb(data);
  const result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop('641',{service:'のるーと中間'}));
  assert.equal(result.photos.length,1);assert.equal(result.photos[0].url,DATA);assert.equal(result.photos[0].photoDate,'');assert.equal(JSON.stringify(data),before);assert.equal(db.state.gets.some(x=>x.key==='main'),true);assert.equal(db.state.gets.filter(x=>x.name==='mp-field-registry-1').length,1);assert.equal(db.state.writes,0);
  const foreign=await P.create({publicData,indexedDB:db.factory}).list(stop('641',{municipality:'別市'}));assert.equal(foreign.photos.length,0);assert.match(foreign.warnings.join(''),/中間市/);
});

test('main-v2が無い場合だけlegacy mainを読む・現行破損を旧控えで隠さない',async()=>{
  let db=idb(local({main:workspace([row()])}));let result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,1);assert.deepEqual(db.state.gets.filter(x=>x.name==='mp-field-registry-1').map(x=>x.key),['main-v2','main']);
  db=idb(local({'main-v2':{broken:true},main:workspace([row()])}));result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,0);assert.match(result.warnings.join(''),/形式/);assert.deepEqual(db.state.gets.filter(x=>x.name==='mp-field-registry-1').map(x=>x.key),['main-v2']);assert.equal(db.state.writes,0);
});

test('現地メモは本登録だけ、保管・無効・仮配置も除外理由を返す',async()=>{
  const flags=[{archived:true},{active:false},{prototype:true},{planLink:{prototype:true}}];
  const db=idb(local({'main-v2':workspace(flags.map(flag=>row(flag)))},bundle([entry(row({photo:{url:SECOND}})),entry(row(),'draft')])));
  const result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,1);assert.equal(result.photos[0].url,SECOND);assert.match(result.photos[0].sourceLabel,/本登録/);for(const word of ['保管','仮配置','仮登録'])assert.match(result.warnings.join(''),new RegExp(word));assert.equal(db.state.writes,0);
});

test('213地点それぞれの代表・追加写真を選べ、109と205の位置再確認も写真利用を妨げない',async()=>{
  const expanded={schemaVersion:1,stops:publicData.stops.map(item=>({id:item.id,locationReviewRequired:item.id==='205',excludeFromNearby:item.id==='205',photos:[{url:'public-data/photos/'+item.id+'.jpg',caption:'MP'+item.id+' 看板の写真'},{url:'public-data/photos/'+item.id+'-02.jpg',caption:'MP'+item.id+' 周辺の写真'}]}))};
  const before=JSON.stringify(expanded),db=idb(),adapter=P.create({publicData:expanded,indexedDB:db.factory});let count=0;
  assert.equal(expanded.stops.length,213);
  for(const item of expanded.stops){const result=await adapter.list(stop(item.id));assert.equal(result.photos.length,2,item.id);assert.deepEqual(result.photos.map(p=>p.role),['primary','additional']);assert.match(result.photos[0].name,/看板/);assert.match(result.photos[1].name,/周辺/);assert.equal(result.photos[1].url,'../public-data/photos/'+item.id+'-02.jpg');count+=result.photos.length;if(item.id==='205'){assert.ok(result.photos.every(p=>/再確認/.test(p.warning)));assert.match(result.warnings.join(''),/編集候補/);}else assert.deepEqual(result.warnings,[]);}
  assert.equal(count,426);assert.equal(JSON.stringify(expanded),before);assert.equal(db.state.writes,0);
});

test('端末台帳・本登録メモの位置再確認は警告付きで残り、重複写真にも警告を保持する',async()=>{
  const registered={...entry(row({mpId:'109',photo:{url:DATA}})),locationReviewRequired:true};
  const data=local({'main-v2':workspace([row({mpId:'109',photo:{url:DATA}})])},bundle([registered])),before=JSON.stringify(data),db=idb(data);
  const result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop('109'));
  assert.equal(result.photos.length,1);assert.equal(result.photos[0].media.url,DATA);assert.equal(result.photos[0].media.sourceService,'のるーとなかま');assert.match(result.photos[0].warning,/再確認/);assert.match(result.photos[0].sourceLabel,/現地台帳.*本登録/);assert.equal(JSON.stringify(data),before);assert.equal(db.state.writes,0);
});

test('写真バイト・位置メタデータを保持し元範囲と私的確認情報は候補へ渡さない',async()=>{
  const position={lat:33.81,lon:130.73,observedAt:'2026-10-01',basis:'元の位置記録'},photo={url:DATA,name:'保存.png',mime:'image/png',capturePosition:position,processingNote:'元の加工記録',waitingArea:{photoDate:'2026-09-30',confirmedBy:'PRIVATE',confirmedSource:'PRIVATE',polygon:[{x:0,y:0},{x:1,y:0},{x:1,y:1}]}};
  const data=local({'main-v2':workspace([row({photo})])}),before=JSON.stringify(data),db=idb(data);const result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());const candidate=result.photos[0];
  assert.equal(candidate.media.url,DATA);assert.deepEqual(candidate.media.capturePosition,position);assert.equal(candidate.media.processingNote,'元の加工記録');assert.equal(candidate.photoDate,'2026-09-30');assert.equal(JSON.stringify(candidate).includes('PRIVATE'),false);assert.equal(candidate.media.waitingArea,undefined);candidate.media.capturePosition.lat=0;assert.equal(JSON.stringify(data),before);
});

test('同一画像を重複排除し日付の不一致を空欄と警告にする',async()=>{
  const a=row({photo:{url:DATA,photographedAt:'2026-09-30'}}),b=row({photo:{url:DATA,waitingArea:{photoDate:'2026-10-02'}},additionalPhotos:[{url:SECOND,photographedAt:'2026-02-30'}]});
  const db=idb(local({'main-v2':workspace([a])},bundle([entry(b)])));const result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,2);assert.equal(result.photos[0].photoDate,'');assert.match(result.photos[0].sourceLabel,/現地台帳.*本登録/);assert.match(result.warnings.join(''),/撮影日/);assert.equal(result.photos[1].photoDate,'');
});

test('外部・別MP・SVG・不正パスを候補にせず公開同一originパスは正規化する',async()=>{
  const urls=['https://example.com/photo.jpg','https://tiida0810.github.io/noriba-lab/public-data/photos/607.jpg','data:image/svg+xml;base64,PHN2Zy8+','https://tiida0810.github.io/private/photo.jpg','javascript:alert(1)','public-data/photos/641.jpg','https://tiida0810.github.io/noriba-lab/public-data/photos/641.jpg'];
  const db=idb(local({'main-v2':workspace([row({photo:null,additionalPhotos:urls.map(url=>({url}))})])}));const result=await P.create({publicData:singlePublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,1);assert.equal(result.photos[0].url,'../public-data/photos/641.jpg');assert.ok(result.warnings.length>=1);
  const malicious={schemaVersion:1,stops:[{id:'641',photos:[{url:'public-data/photos/../641.jpg'},{url:'public-data/photos/641.jpg?leak=1'},{url:'public-data/photos/607.jpg'}]}]};const unsafe=await P.create({publicData:malicious,indexedDB:idb().factory}).list(stop());assert.equal(unsafe.photos.length,0);assert.ok(unsafe.warnings.length>0);
});

test('無いDBのupgradeをabortしDBを作成せず、読取エラーを0件成功と偽らない',async()=>{
  let db=idb({}, {enumerate:false}),result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,0);assert.deepEqual(result.warnings,[]);assert.equal(db.state.aborts,2);assert.equal(db.state.writes,0);assert.ok(db.state.opens.every(x=>x.version.length===0));
  for(const settings of [{openError:true},{readError:true}]){db=idb(local({'main-v2':workspace([row()])}),settings);result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,0);assert.equal(result.warnings.length,2);assert.equal(db.state.writes,0);}
});

test('追加写真を含み、同じ写真の位置メタの不一致は混合せず警告する',async()=>{
  const position={lat:33.8,lon:130.7,observedAt:'',basis:'台帳'},main=row({photo:{url:DATA,capturePosition:position},additionalPhotos:[{url:SECOND}]}),memo=row({photo:{url:DATA,capturePosition:{...position,basis:'メモ'}}});
  const db=idb(local({'main-v2':workspace([main])},bundle([entry(memo)]))),result=await P.create({publicData:emptyPublic,indexedDB:db.factory}).list(stop());assert.equal(result.photos.length,2);assert.deepEqual(result.photos[0].media.capturePosition,position);assert.match(result.warnings.join(''),/位置記録.*異な/);
});

test('同画像の旧名・現行名が併存すると保存元サービス別の候補を選べる',async()=>{
  const old=row({service:'のるーと中間'}),current=row({service:'のるーとなかま'}),db=idb(local({'main-v2':workspace([old,current])},bundle([entry(row({service:'のるーと中間',photo:{url:SECOND}}))])));
  const result=await P.create({publicData,indexedDB:db.factory}).list(stop());
  const samePhoto=result.photos.filter(p=>p.url===DATA),memo=result.photos.find(p=>p.url===SECOND),published=result.photos.find(p=>p.url.startsWith('../'));
  assert.deepEqual(samePhoto.map(p=>p.media.sourceService),['のるーと中間','のるーとなかま']);assert.match(samePhoto[0].sourceLabel,/のるーと中間/);assert.match(samePhoto[1].sourceLabel,/のるーとなかま/);assert.match(result.warnings.join(''),/保存元サービス名を選んで/);assert.notEqual(samePhoto[0].id,samePhoto[1].id);
  assert.equal(memo.media.sourceService,'のるーと中間');assert.equal(published.media.sourceService,undefined);
  assert.equal(samePhoto.length,2);assert.equal(db.state.writes,0);
});

test('公開写真は保存元が一つなら併合し、旧名・現行名で曖昧な場合は独立候補にする',async()=>{
  const url='https://tiida0810.github.io/noriba-lab/public-data/photos/641.jpg',old=row({service:'のるーと中間',photo:{url}}),current=row({photo:{url}});
  let db=idb(local({'main-v2':workspace([old])})),result=await P.create({publicData:singlePublic,indexedDB:db.factory}).list(stop());
  assert.equal(result.photos.length,1);assert.equal(result.photos[0].media.sourceService,'のるーと中間');assert.match(result.photos[0].sourceLabel,/公開収録写真/);
  db=idb(local({'main-v2':workspace([old,current])}));result=await P.create({publicData:singlePublic,indexedDB:db.factory}).list(stop());
  assert.equal(result.photos.length,3);assert.deepEqual(result.photos.map(p=>p.media.sourceService),['のるーと中間','のるーとなかま',undefined]);assert.equal(new Set(result.photos.map(p=>p.id)).size,3);assert.match(result.warnings.join(''),/保存先未指定/);
});

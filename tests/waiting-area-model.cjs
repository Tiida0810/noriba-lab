const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const M=require('../field/waiting-area-model.js');
const stops=M.catalog(JSON.parse(fs.readFileSync(require.resolve('../public-data/udc2026.json'),'utf8')));
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
function record(id='641') {const out=M.blank(stops.find(s=>s.id===id));out.photo={dataUrl:pixel,width:1,height:1};out.polygon={space:'normalized-photo',closed:true,points:[{x:.1,y:.2},{x:.8,y:.2},{x:.8,y:.7},{x:.1,y:.7}]};out.updatedAt='2026-11-30T12:00:00.000Z';return out;}
test('公開213MPを同じカタログとして読み、607以外を選択できる',()=>{assert.equal(stops.length,213);for(const id of ['401','428','429','513','625','626','641','607'])assert.equal(M.validate(record(id),stops).stop.id,id);});
test('MP切替は新しい記録を作り、前の写真・確認・範囲を複製しない',()=>{const first=record();first.confirmation='recorded';first.confirmedBy='検証';first.confirmedAt='2026-11-30';first.confirmationSource='人工テスト';const other=M.blank(stops.find(s=>s.id==='513'));assert.equal(other.photo,null);assert.equal(other.confirmation,'unconfirmed');assert.deepEqual(other.polygon.points,[]);assert.equal(first.stop.id,'641');});
test('旧607形式は読み込み、サービス名を現在の台帳にそろえる',()=>{const old=record('607');old.stop.service='のるーと中間';assert.equal(M.parse(JSON.stringify(old),stops).stop.service,'のるーとなかま');});
test('登録外番号・他自治体・重複カタログを拒否する',()=>{const v=record();v.stop.id='999';assert.throws(()=>M.validate(v,stops),/一覧/);v.stop.municipality='別の市';assert.throws(()=>M.validate(v),/中間市/);const raw={schemaVersion:1,stops:[{id:'1',name:'a',lat:33,lon:130},{id:'1',name:'b',lat:33,lon:130}]};assert.throws(()=>M.catalog(raw),/重複/);});
test('JSONの座標・名称ではなく登録済みの位置と名前を採用する',()=>{const v=record();v.stop.name='古い表記';v.stop.referenceLocation.lat=1;const checked=M.validate(v,stops);assert.equal(checked.stop.name,stops.find(s=>s.id==='641').name);assert.equal(checked.stop.referenceLocation.lat,stops.find(s=>s.id==='641').referenceLocation.lat);});
test('交差・面積ゼロ・範囲外・頂点超過・未閉鎖を保存しない',()=>{for(const points of [[{x:0,y:0},{x:1,y:1},{x:1,y:0},{x:0,y:1}],[{x:0,y:0},{x:.1,y:.1},{x:.2,y:.2}],[{x:-1,y:0},{x:1,y:0},{x:1,y:1}],Array.from({length:13},(_,i)=>({x:.5+.4*Math.cos(i),y:.5+.4*Math.sin(i)}))])assert.equal(M.validPolygon(points),false);const v=record();v.polygon.closed=false;assert.throws(()=>M.validate(v),/閉じて/);});
test('確認記録なしで確認済みにせず、描き直しで確認情報を解除する',()=>{const v=record();v.confirmation='recorded';assert.throws(()=>M.validate(v),/確認相手/);Object.assign(v,{confirmedBy:'テスト',confirmedAt:'2026-11-30',confirmationSource:'テスト回答'});assert.equal(M.validate(v).confirmation,'recorded');const changed=M.resetConfirmation(v);assert.equal(changed.confirmation,'unconfirmed');assert.equal(changed.confirmedBy,'');assert.equal(v.confirmation,'recorded');});
test('無効日付・写真偽装・不正JSONを拒否する',()=>{const v=record();v.photoDate='2026-02-30';assert.throws(()=>M.validate(v),/撮影日/);v.photoDate='';v.photo.dataUrl='data:image/png;base64,dGVzdA==';assert.throws(()=>M.validate(v),/形式/);assert.throws(()=>M.parse('{'),/JSON/);});
test('写真と範囲とMP番号がJSON往復後に一致する',()=>{const v=record('513');v.landmark='人工検証';assert.deepEqual(M.parse(JSON.stringify(v)),v);});

const Registry=require('../field/mp-field-registry.js');
global.MPFieldRegistry=Registry;
const Capture=require('../field/field-capture-model.js');
global.FieldCaptureModel=Capture;
const Catalog=require('../field/field-stop-catalog.js');
const vm=require('node:vm'),path=require('node:path');
const appSource=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function appModule(name){let at=appSource.indexOf('global.'+name+'=');if(at<0)at=appSource.indexOf('global.'+name+' =');assert.ok(at>=0,name);const start=appSource.lastIndexOf('\n(function',at)+1,end=appSource.indexOf(';',appSource.indexOf('\n})(',at))+1;return appSource.slice(start,end);}
const app=vm.createContext({TextEncoder,TextDecoder,URL,Date,Buffer,MPFieldRegistry:Registry,ReadableData:{render:()=>'',install:function install(w){w.ReadableData={render:()=>''};}}});
for(const name of ['MPFieldMapViewer','MPFieldMapExport','MPSchematicFieldMap'])vm.runInContext(appModule(name),app);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../field/expansion-field.js'),'utf8'),app);
function importCapture(base,bundle){const preview=Capture.planImport(base,bundle,{duplicateMode:'append'});return {preview,workspace:Capture.applyImport(base,bundle,preview)};}
function buildGuides(workspace){const photo=workspace.records[0].photo.url,bytes=Buffer.from(photo.split(',')[1],'base64'),digest=require('node:crypto').createHash('sha256').update(bytes).digest('hex');const row=workspace.records[0],profile={format:'mp-schematic-map-1',id:'integration-test',municipality:row.municipality,service:row.service,image:{dataUrl:photo,width:1,height:1,sha256:digest},hotspots:[{mpId:row.mpId,x:.1,y:.1,width:.3,height:.3}]};return [app.PlanningExpansionField.guideHTML(workspace,{metadata:[]}),app.MPFieldMapExport.build(workspace).html,app.MPSchematicFieldMap.build(workspace,profile).html];}

test('新待つ範囲→PC用現地メモ→台帳JSON→3種類の案内HTMLへ同じ写真と範囲を渡す',()=>{
  const v=record('641');v.photoDate='2026-11-22';v.landmark='統合検証の目印';v.description='写真上に記録した範囲';
  const transfer=Capture.parse(Capture.stringify(M.toCapture(v)));
  assert.equal(transfer.entries[0].status,'registered');assert.equal(transfer.entries[0].fields.confirmation,'unconfirmed');assert.equal(transfer.entries[0].fields.observedAt,'');
  const imported=importCapture(Registry.empty(),transfer),saved=Registry.parseJSON(Registry.stringify(imported.workspace));
  assert.equal(saved.records[0].mpId,'641');assert.equal(saved.records[0].photo.url,pixel);assert.deepEqual(saved.records[0].photo.waitingArea.polygon,v.polygon.points);assert.equal(saved.records[0].photo.waitingArea.photoDate,'2026-11-22');
  for(const output of buildGuides(saved)){assert.match(output,/統合検証の目印/);assert.match(output,/waiting-area-hatch/);assert.match(output,/写真内に記録した待つ範囲/);}
});
test('新画面の確認日YYYY-MM-DDと私的回答は台帳だけに保存し案内HTMLへ渡さない',()=>{
  const v=record('513');Object.assign(v,{confirmation:'recorded',confirmedBy:'PRIVATE_確認相手_9317',confirmedAt:'2026-11-29',confirmationSource:'PRIVATE_回答内容_2619'});
  const saved=importCapture(Registry.empty(),M.toCapture(v)).workspace;
  const a=saved.records[0].photo.waitingArea;assert.equal(a.confirmation,'field');assert.equal(a.confirmedAt,'2026-11-29');assert.equal(a.confirmedBy,v.confirmedBy);assert.equal(a.confirmedSource,v.confirmationSource);
  assert.match(Registry.stringify(saved),/PRIVATE_確認相手_9317/);
  for(const output of buildGuides(saved)){assert.doesNotMatch(output,/PRIVATE_確認相手_9317|PRIVATE_回答内容_2619/);assert.match(output,/確認の記録あり/);}
});
test('新画面で同じ写真の範囲を再編集してPCへ追記し、位置と名称は保持する',()=>{
  const v=record(),first=importCapture(Registry.empty(),M.toCapture(v)).workspace;
  const changed=M.resetConfirmation(v);changed.polygon.points=[{x:.2,y:.3},{x:.7,y:.3},{x:.7,y:.6}];changed.description='再編集後';
  const result=importCapture(first,M.toCapture(changed));assert.equal(result.preview.summary.waitingAreasUpdated,1);assert.equal(result.workspace.records[0].additionalPhotos.length,0);assert.deepEqual(result.workspace.records[0].photo.waitingArea.polygon,changed.polygon.points);assert.equal(result.workspace.records[0].lat,first.records[0].lat);assert.equal(result.workspace.records[0].name,first.records[0].name);
  assert.equal(importCapture(result.workspace,M.toCapture(changed)).preview.summary.waitingAreasUpdated,0);
});
test('公開213地点を写真なしの選択用カタログに変換し、撮影日や現地確認を推測しない',()=>{
  const raw=JSON.parse(fs.readFileSync(require.resolve('../public-data/udc2026.json'),'utf8')),before=JSON.stringify(raw),catalog=Catalog.fromPublicData(raw,{now:'2026-11-30T12:00:00.000Z'});
  assert.equal(catalog.entries.length,213);assert.equal(new Set(catalog.entries.map(e=>e.mpId)).size,213);
  const picked=Catalog.createCaptureFields(catalog.entries.find(e=>e.mpId==='641'));
  assert.equal(picked.name,'中間南小学校');assert.equal(picked.confirmation,'unconfirmed');assert.equal(picked.photo,null);assert.match(picked.coordinateBasis,/現地で未照合/);assert.equal(JSON.stringify(raw),before);
  assert.throws(()=>Catalog.fromPublicData({schemaVersion:1,stops:[{name:'番号なし',lat:33,lon:130}]}),/番号/);
});

test('既存写真のバイトと位置メタデータを保ち、PC再取込では写真を増やさず範囲だけ更新する',()=>{
  const first=record('641'),fields=M.toCapture(first).entries[0].fields;
  const media={...fields.photo,name:'既存の南小学校.png',mime:'image/png',capturePosition:{lat:33.8151,lon:130.7382,observedAt:'2026-11-22',basis:'写真を登録したときの位置記録'},processingNote:'既存の表示用コピー・元画像は別保管'};
  const base=Registry.upsert(Registry.empty(),{...fields,photo:media}),before=Registry.stringify(base);
  const edited=record('641');edited.photo={dataUrl:media.url,width:1,height:1,name:media.name,mime:media.mime,capturePosition:media.capturePosition,processingNote:media.processingNote};
  edited.polygon.points=[{x:.2,y:.3},{x:.7,y:.3},{x:.7,y:.6}];
  const restored=M.parse(JSON.stringify(edited),stops),bundle=M.toCapture(restored),incoming=bundle.entries[0].fields.photo;
  assert.equal(restored.photo.dataUrl,media.url);assert.equal(incoming.url,media.url);assert.equal(incoming.name,media.name);assert.equal(incoming.mime,media.mime);assert.equal(incoming.processingNote,media.processingNote);assert.deepEqual(incoming.capturePosition,media.capturePosition);
  assert.equal(restored.photoDate,'');assert.equal(bundle.entries[0].fields.observedAt,'');assert.equal(incoming.waitingArea.confirmation,'unconfirmed');
  const result=importCapture(base,bundle);assert.equal(result.preview.summary.photosAdded,0);assert.equal(result.preview.summary.waitingAreasUpdated,1);assert.equal(result.workspace.records[0].additionalPhotos.length,0);assert.equal(result.workspace.records[0].photo.url,media.url);assert.deepEqual(result.workspace.records[0].photo.capturePosition,media.capturePosition);assert.deepEqual(result.workspace.records[0].photo.waitingArea.polygon,edited.polygon.points);
  assert.equal(Registry.stringify(base),before);assert.equal(importCapture(result.workspace,bundle).preview.summary.waitingAreasUpdated,0);
});

test('写真の任意メタデータは台帳と同じ制限で検証し、不正な位置や長すぎる説明を保持しない',()=>{
  const original={dataUrl:pixel,width:1,height:1,name:'写'.repeat(240),mime:'IMAGE/PNG',processingNote:'説'.repeat(500),capturePosition:{lat:'33.8',lon:'130.7',observedAt:'2026-11-22',basis:'根'.repeat(500)}};
  const normalized=M.normalizePhoto(original),expected=Registry.normalizeRecord({municipality:'中間市',service:'のるーとなかま',mpId:'641',name:'検証',photo:{...original,url:pixel}}).photo;
  for(const key of ['name','mime','capturePosition','processingNote'])assert.deepEqual(normalized[key],expected[key]);
  assert.equal(original.capturePosition.lat,'33.8');assert.equal(normalized.dataUrl,pixel);
  for(const patch of [{name:'写'.repeat(241)},{processingNote:'説'.repeat(501)},{processingNote:{}},{capturePosition:{lat:91,lon:130}},{capturePosition:{lat:33,lon:null}},{capturePosition:{lat:33,lon:130,observedAt:'2026-02-30'}}])assert.throws(()=>M.normalizePhoto({...original,...patch}));
});

test('旧写真JSON形状を維持し、選択元の待つ範囲・確認根拠・外部URLは写真メタデータへ取り込まない',()=>{
  const old=record('607');assert.deepEqual(M.parse(JSON.stringify(old)),old);assert.deepEqual(M.normalizePhoto(old.photo),old.photo);
  const incoming={...old.photo,name:'既存写真.png',waitingArea:{polygon:[{x:0,y:0},{x:1,y:0},{x:1,y:1}],confirmation:'field',confirmedBy:'古い確認者',confirmedAt:'2026-11-22',confirmedSource:'古い回答'},confirmedBy:'旧根拠',sourceUrl:'https://example.com/private.png'};
  const normalized=M.normalizePhoto(incoming);assert.deepEqual(Object.keys(normalized).sort(),['dataUrl','height','name','width']);
  old.photo=normalized;const exported=M.toCapture(old).entries[0].fields.photo;assert.equal(exported.waitingArea.confirmation,'unconfirmed');assert.equal(exported.waitingArea.confirmedBy,'');assert.equal(exported.waitingArea.confirmedSource,'');assert.equal(exported.waitingArea.photoDate,'');assert.equal(exported.sourceUrl,undefined);
});

test('旧サービス表記の写真は元の台帳キーへ戻し、同じMPの別レコードを作らない',()=>{
  const v=record('641'),original=M.toCapture(v).entries[0].fields;
  const base=Registry.upsert(Registry.empty(),{...original,service:'のるーと中間'}),key=base.records[0].key;
  v.photo.sourceService='のるーと中間';v.polygon.points=[{x:.2,y:.3},{x:.7,y:.3},{x:.7,y:.6}];
  const roundtrip=M.parse(JSON.stringify(v),stops);assert.equal(roundtrip.stop.service,'のるーとなかま');assert.equal(roundtrip.photo.sourceService,'のるーと中間');
  const bundle=M.toCapture(roundtrip),fields=bundle.entries[0].fields;assert.equal(fields.service,'のるーと中間');assert.equal(fields.municipality,'中間市');assert.equal(fields.mpId,'641');assert.equal(fields.photo.sourceService,undefined);
  const result=importCapture(base,bundle);assert.equal(result.preview.summary.added,0);assert.equal(result.preview.summary.photosAdded,0);assert.equal(result.preview.summary.waitingAreasUpdated,1);assert.equal(result.workspace.records.length,1);assert.equal(result.workspace.records[0].key,key);
});

test('保存元サービス名は中間市の既知2表記だけを許可し、指定なしは従来のキーを使う',()=>{
  for(const service of ['別サービス','',null,123,' のるーと中間 '])assert.throws(()=>M.normalizePhoto({...record().photo,sourceService:service}),/サービス名/);
  const canonical=record();canonical.photo.sourceService='のるーとなかま';assert.equal(M.toCapture(canonical).entries[0].fields.service,'のるーとなかま');
  const old=record();assert.equal(M.parse(JSON.stringify(old)).photo.sourceService,undefined);assert.equal(M.toCapture(old).entries[0].fields.service,'のるーとなかま');
});

test('試験用MP429の位置相違報告はJSONとPC現地メモへ保持し、428の写真・記録へ移さない',()=>{
  const stops=JSON.parse(JSON.stringify(M.catalog(require('../public-data/udc2026.json'))));
  Object.assign(stops.find(stop=>stop.id==='429'),{positionNote:'テスト用の位置注記',positionReviewRequired:true});
  const selected=stops.find(stop=>stop.id==='429'),previous=stops.find(stop=>stop.id==='428');
  assert.equal(selected.positionReviewRequired,true);assert.ok(selected.positionNote);
  assert.equal(selected.locationReviewRequired,undefined);assert.equal(previous.positionNote,undefined);assert.equal(previous.positionReviewRequired,undefined);
  const v=record('429');v.description='範囲保存を確かめる人工試験の説明';
  const restored=M.parse(JSON.stringify(v),stops);assert.equal(restored.stop.positionNote,selected.positionNote);assert.equal(restored.stop.positionReviewRequired,true);
  const fields=Capture.parse(Capture.stringify(M.toCapture(restored))).entries[0].fields;
  assert.equal(fields.notes,selected.positionNote+'\n'+v.description);assert.equal(fields.photo.waitingArea.description,v.description);assert.equal(fields.locationReviewRequired,undefined);
  assert.equal(fields.lat,selected.referenceLocation.lat);assert.equal(fields.lon,selected.referenceLocation.lon);assert.equal(fields.confirmation,'unconfirmed');
  const next=record('428');assert.equal(M.parse(JSON.stringify(next),stops).stop.positionNote,undefined);assert.equal(M.toCapture(next).entries[0].fields.notes,'');
  assert.deepEqual(Object.keys(previous).sort(),['id','municipality','name','referenceLocation','service']);
});

test('任意の位置注意は型・2000字上限を検証し、以前のstop形状を変えない',()=>{
  const legacy=stops.find(stop=>stop.id==='641'),before=JSON.stringify(legacy);
  assert.deepEqual(M.normalizeStop(legacy),legacy);assert.equal(JSON.stringify(legacy),before);
  assert.equal(M.normalizeStop({...legacy,positionNote:'注'.repeat(2000),positionReviewRequired:false}).positionNote.length,2000);
  for(const note of ['注'.repeat(2001),null,{},42,'注意\u0000'])assert.throws(()=>M.normalizeStop({...legacy,positionNote:note}));
  for(const flag of ['true',1,null,{}])assert.throws(()=>M.normalizeStop({...legacy,positionReviewRequired:flag}));
  const raw={schemaVersion:1,updatedAt:'2026-12-07',stops:[{id:'429',name:'検証用',lat:33,lon:130,coordinateBasis:'参考位置',positionNote:'位置注意',positionReviewRequired:true}]};
  const normalized=M.catalog(raw)[0];assert.equal(normalized.positionNote,'位置注意');assert.equal(normalized.positionReviewRequired,true);
  raw.stops[0].positionReviewRequired='true';assert.throws(()=>M.catalog(raw));
});

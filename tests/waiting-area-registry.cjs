'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const repo=path.resolve(__dirname,'..'),C=require('../field/mp-field-registry.js');
global.MPFieldRegistry=C;
const M=require('../field/field-capture-model.js');
const tests=[];
const test=(name,fn)=>tests.push({name,fn});
const clone=x=>JSON.parse(JSON.stringify(x));
const now='2026-11-30T12:00:00.000Z';
const url='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
const area={polygon:[{x:.1,y:.2},{x:.8,y:.2},{x:.7,y:.8}],photoDate:'2026-11-22',landmark:'白い看板',description:'道路側へ出ずに確認',confirmation:'unconfirmed',confirmedBy:'',confirmedAt:'',confirmedSource:''};
const publicArea=clone(area);for(const key of ['confirmedBy','confirmedAt','confirmedSource'])delete publicArea[key];
const fields={municipality:'中間市',service:'のるーとなかま',mpId:'641',name:'中間南小学校',lat:33.815116,lon:130.738203,elevationM:null,address:'',observedAt:'',coordinateBasis:'受領資料の参考位置',confirmation:'unconfirmed',notes:'写真内の待つ範囲の試験記録',photo:{url,name:'現地写真.png',mime:'image/png',waitingArea:area},additionalPhotos:[],video:null};
function bundle(raw=fields){let b=M.saveDraft(M.empty(),raw,{now});return M.register(b,b.entries[0].id,{reviewed:true,now});}
function workspace(raw=fields){return C.upsert(C.empty(),raw,{now});}
function captureImport(w,b,mode='append'){const preview=M.planImport(w,b,{duplicateMode:mode});return {preview,next:M.applyImport(w,b,preview)};}

const html=fs.readFileSync(path.join(repo,'index.html'),'utf8');
function moduleSource(api){const markers=['global.'+api+'=','global.'+api+' ='];const at=markers.map(m=>html.indexOf(m)).find(i=>i>=0);assert.ok(at>=0,api+' embedded module missing');const start=html.lastIndexOf('\n(function',at)+1,end=html.indexOf(';',html.indexOf('\n})(',at))+1;return html.slice(start,end);}
const context=vm.createContext({console,TextEncoder,TextDecoder,URL,Date,Buffer,setTimeout,clearTimeout,MPFieldRegistry:C,ReadableData:{render:()=>'',install:function install(w){w.ReadableData={render:()=>''};}}});
for(const name of ['MPFieldRegistry','FieldCaptureModel','ProvidedFieldImport','MPFieldMapViewer','MPFieldMapExport','MPSchematicFieldMap']){
  vm.runInContext(moduleSource(name),context,{filename:name});
}
vm.runInContext(fs.readFileSync(path.join(repo,'field/expansion-field.js'),'utf8'),context,{filename:'expansion-field.js'});
const plain=x=>JSON.parse(JSON.stringify(x));

test('旧写真・形式1台帳に新項目を強制しない',()=>{
  const old=clone(fields);delete old.photo.waitingArea;
  const w=C.validateWorkspace({schemaVersion:1,updatedAt:'',records:[old]});
  assert.equal(w.records[0].photo.waitingArea,undefined);
  assert.equal(M.toRegistry(bundle(old)).records[0].photo.waitingArea,undefined);
});
test('写真範囲が仮登録→本登録→現地メモJSON→PC台帳JSONを往復',()=>{
  const b=M.parse(M.stringify(bundle()));
  assert.deepEqual(b.entries[0].fields.photo.waitingArea,area);
  const w=C.parseJSON(C.stringify(M.toRegistry(b)));
  assert.deepEqual(w.records[0].photo.waitingArea,area);
  assert.equal(w.records[0].observedAt,'');assert.equal(w.records[0].confirmation,'unconfirmed');
});
test('現地確認の記録者・日時・根拠を保持',()=>{
  const f=clone(fields);f.photo.waitingArea={...area,confirmation:'field',confirmedBy:'試験記録者',confirmedAt:now,confirmedSource:'本人がこの写真の場所を照合'};
  assert.deepEqual(M.toRegistry(bundle(f)).records[0].photo.waitingArea,f.photo.waitingArea);
});
test('同じ写真の範囲更新をプレビューして追記・再取込は変更なし',()=>{
  const existing=workspace(),f=clone(fields);f.name='受領側の別表記';f.lat=33.8;f.photo.waitingArea.description='再編集した範囲';
  const {preview,next}=captureImport(existing,bundle(f));
  assert.equal(preview.summary.waitingAreasUpdated,1);assert.match(preview.rows[0].reason,/待つ範囲を1件更新/);
  assert.equal(next.records[0].name,fields.name);assert.equal(next.records[0].lat,fields.lat);
  assert.equal(next.records[0].photo.waitingArea.description,'再編集した範囲');assert.equal(next.records[0].additionalPhotos.length,0);
  assert.equal(captureImport(next,bundle(f)).preview.summary.appended,0);
});
test('重複を維持する設定では範囲を書き換えない',()=>{
  const f=clone(fields);f.photo.waitingArea.description='変更';
  const {next,preview}=captureImport(workspace(),bundle(f),'skip');assert.equal(preview.summary.waitingAreasUpdated,0);assert.deepEqual(next.records[0].photo.waitingArea,area);
});
test('旧写真の再取込・通常フォーム更新で範囲を消さない',()=>{
  const f=clone(fields);delete f.photo.waitingArea;
  const w=workspace();assert.deepEqual(captureImport(w,bundle(f)).next.records[0].photo.waitingArea,area);
  assert.deepEqual(C.upsert(w,f,{previousKey:w.records[0].key,now}).records[0].photo.waitingArea,area);
});
test('明示nullだけが待つ範囲を削除し、プレビューに表示する',()=>{
  const f=clone(fields);f.photo.waitingArea=null;const result=captureImport(workspace(),bundle(f));assert.equal(result.next.records[0].photo.waitingArea,null);assert.equal(result.preview.summary.waitingAreasUpdated,1);
});
test('追加写真の範囲も写真単位で保存・代表写真変更後も保持',()=>{
  const f=clone(fields);f.additionalPhotos=[{url:url.replace('iVBOR','jVBOR'),name:'2枚目',waitingArea:{...area,description:'2枚目だけの範囲'}}];
  let w=workspace(f);assert.equal(w.records[0].additionalPhotos[0].waitingArea.description,'2枚目だけの範囲');
  const r=w.records[0];w=C.upsert(w,{...r,photo:r.additionalPhotos[0],additionalPhotos:[r.photo]},{previousKey:r.key,now});
  assert.equal(w.records[0].photo.waitingArea.description,'2枚目だけの範囲');assert.deepEqual(w.records[0].additionalPhotos[0].waitingArea,area);
});
test('写真差替え時は古い画像の範囲を引継がない',()=>{
  const w=workspace(),f=clone(fields);f.photo={url:url.replace('iVBOR','jVBOR'),name:'新しい写真'};
  assert.equal(C.upsert(w,f,{previousKey:w.records[0].key,now}).records[0].photo.waitingArea,undefined);
});
test('範囲の不正数値・交差・退化・不正日付・未知項目を拒否',()=>{
  for(const changed of [
    {polygon:[{x:0,y:0},{x:2,y:0},{x:0,y:1}]},
    {polygon:[{x:0,y:0},{x:.5,y:.5},{x:1,y:1}]},
    {polygon:[{x:0,y:0},{x:1,y:1},{x:0,y:1},{x:1,y:0}]},
    {polygon:[{x:0,y:0},{x:0,y:0},{x:1,y:1}]},
    {polygon:[{x:NaN,y:0},{x:1,y:0},{x:1,y:1}]},
    {photoDate:'2026-02-30'},{confirmation:'official'},{secret:'unknown'},
  ])assert.throws(()=>C.normalizeWaitingArea({...area,...changed}));
});
test('写真同期前位置が違う場合に範囲更新を拒否',()=>{
  const w=workspace(),f=clone(fields);f.photo.capturePosition={lat:33,lon:130,observedAt:'',basis:'別写真位置'};
  assert.throws(()=>captureImport(w,bundle(f)),/位置記録が異なり/);
});
test('確認後に範囲が変わった取込プランを拒否',()=>{
  const w=workspace(),b=bundle(),plan=M.planImport(w,b,{duplicateMode:'append'});b.entries[0].fields.photo.waitingArea.description='確認後の変更';
  assert.throws(()=>M.applyImport(w,b,plan),/確認し直し/);
});
test('埋込モデルとスマホ用モデルは同じ範囲を保持する',()=>{
  assert.deepEqual(plain(context.MPFieldRegistry.normalizeRecord(fields)),C.normalizeRecord(fields));
  const b=bundle();assert.deepEqual(plain(context.FieldCaptureModel.validateBundle(b)),b);
  const f=clone(fields);f.photo.waitingArea.description='本体コピー更新';
  assert.equal(context.FieldCaptureModel.planImport(workspace(),bundle(f),{duplicateMode:'append'}).summary.waitingAreasUpdated,1);
});
test('写真説明HTMLにSVGの範囲と撮影日・説明を保存し文字列をエスケープ',()=>{
  const f=clone(fields);f.photo.waitingArea.landmark='<script>alert(1)</script>';
  const doc=context.PlanningExpansionField.guideHTML(workspace(f),{metadata:[]});
  assert.match(doc,/<polygon points="0.1,0.2 0.8,0.2 0.7,0.8"/);assert.match(doc,/2026-11-22/);assert.match(doc,/&lt;script&gt;/);assert.doesNotMatch(doc,/<script>alert/);
});
function fakeDocument(){const nodes=new Map();const make=id=>({id,value:'',innerHTML:'',textContent:'',style:{},classList:{toggle(){}},addEventListener(){},setAttribute(){},querySelectorAll(){return[];},querySelector(){return null;},focus(){},showModal(){this.open=true;},close(){this.open=false;}});return {nodes,defaultView:{MPFieldRegistry:C,ReadableData:{render:()=>''}},getElementById(id){if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id);},querySelectorAll(){return[];},addEventListener(){}};}
test('保存地図HTMLのpayloadと実行される閲覧画面に範囲が残る',()=>{
  const result=context.MPFieldMapExport.build(workspace(),{createdAt:now});
  assert.match(result.html,/function waitingPhotoHTML/);assert.match(result.html,/waitingArea/);
  const raw=result.html.match(/<script id="mp-field-map-payload" type="application\/json">([\s\S]*?)<\/script>/)[1];const payload=JSON.parse(raw);
  assert.deepEqual(payload.workspace.records[0].photo.waitingArea,publicArea);
  const doc=fakeDocument();context.MPFieldMapViewer.run(payload,doc,C.waitingPhotoHTML);assert.match(doc.getElementById('fm-detail').innerHTML,/<polygon points=/);
  for(const match of result.html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(!match[0].includes('type="application/json"'))new vm.Script(match[1]);
});
test('通常の台帳JSON再取込でも同じ写真の範囲更新・維持・削除を確認',()=>{
  const old=workspace(),f=clone(fields);f.photo.waitingArea.description='台帳JSON経由の更新';const incoming=workspace(f);
  const preview=context.ProvidedFieldImport.inspect(old,incoming,{duplicateMode:'append',now});
  assert.equal(preview.summary.waitingAreasUpdated,1);assert.match(preview.rows[0].reason,/待つ範囲を1件更新/);
  const next=context.ProvidedFieldImport.apply(old,incoming,preview).workspace;
  assert.equal(next.records[0].photo.waitingArea.description,'台帳JSON経由の更新');
  assert.equal(context.ProvidedFieldImport.inspect(old,incoming,{duplicateMode:'keep',now}).summary.waitingAreasUpdated,0);
  f.photo.waitingArea=null;const clearing=workspace(f),clearPreview=context.ProvidedFieldImport.inspect(next,clearing,{duplicateMode:'append',now});
  assert.equal(context.ProvidedFieldImport.apply(next,clearing,clearPreview).workspace.records[0].photo.waitingArea,null);
});
test('案内図付きHTMLにも写真範囲と単独動作する描画関数を保存',()=>{
  const digest=require('node:crypto').createHash('sha256').update(Buffer.from(url.split(',')[1],'base64')).digest('hex');
  const profile={format:'mp-schematic-map-1',id:'test-map',municipality:fields.municipality,service:fields.service,image:{dataUrl:url,width:1,height:1,sha256:digest},hotspots:[{mpId:fields.mpId,x:.1,y:.1,width:.2,height:.2}]};
  const result=context.MPSchematicFieldMap.build(workspace(),profile,{createdAt:now});
  assert.match(result.html,/function waitingPhotoHTML/);
  const raw=result.html.match(/<script id="mp-schematic-field-payload" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.deepEqual(JSON.parse(raw).workspace.records[0].photo.waitingArea,publicArea);
  for(const match of result.html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(!match[0].includes('type="application/json"'))new vm.Script(match[1]);
});
test('確認記録には相手・日付・根拠が必要で、日付だけの精度を保つ',()=>{
  assert.throws(()=>C.normalizeWaitingArea({...area,confirmation:'field'}),/確認相手/);
  const checked=C.normalizeWaitingArea({...area,confirmation:'field',confirmedBy:'確認相手',confirmedAt:'2026-11-30',confirmedSource:'回答を記録'});
  assert.equal(checked.confirmedAt,'2026-11-30');
});
test('案内HTMLの表示と埋込payloadに私的確認情報を含めず、台帳は保持',()=>{
  const f=clone(fields);Object.assign(f.photo.waitingArea,{confirmation:'field',confirmedBy:'PRIVATE_NAME_8329',confirmedAt:'2026-11-30',confirmedSource:'PRIVATE_REPLY_2801'});
  const w=workspace(f),saved=C.stringify(w);assert.match(saved,/PRIVATE_NAME_8329/);assert.match(saved,/PRIVATE_REPLY_2801/);
  const simple=context.PlanningExpansionField.guideHTML(w,{metadata:[]}),map=context.MPFieldMapExport.build(w,{createdAt:now}).html;
  for(const output of [simple,map]){assert.doesNotMatch(output,/PRIVATE_NAME_8329|PRIVATE_REPLY_2801/);assert.match(output,/確認の記録あり/);assert.match(output,/waiting-area-hatch/);}
  assert.equal(w.records[0].photo.waitingArea.confirmedSource,'PRIVATE_REPLY_2801');
});

let passed=0;for(const {name,fn}of tests){try{fn();passed++;console.log('PASS '+name);}catch(error){console.error('FAIL '+name);console.error(error);process.exitCode=1;}}
console.log(`${passed}/${tests.length} waiting-area registry tests passed`);

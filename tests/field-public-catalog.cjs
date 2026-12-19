'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../field/mp-field-registry.js');global.MPFieldRegistry=C;
const M=require('../field/field-capture-model.js'),S=require('../field/field-stop-catalog.js');
const raw=JSON.parse(fs.readFileSync(path.join(__dirname,'../public-data/udc2026.json'),'utf8'));
const source=fs.readFileSync(path.join(__dirname,'../field/field-capture-ui.js'),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
class Node {
  constructor(id=''){this.id=id;this.value='';this.checked=false;this.hidden=false;this.children=[];this.handlers={};this.dataset={};this.style={};this.classList={toggle(){}};}
  addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);}
  setAttribute(){} removeAttribute(){} appendChild(node){this.children.push(node);return node;}
  replaceChildren(...nodes){this.children=nodes;} querySelectorAll(){return[];} querySelector(){return null;} focus(){}
  async fire(type){for(const fn of this.handlers[type]||[])await fn({preventDefault(){},target:this});}
}
async function harness(catalog=null,fetcher=null,initialNotes=M.empty(),extra={}){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);};
  let state={schemaVersion:1,revision:0,catalog:catalog&&clone(catalog)},writes=0,fetches=0,notes=clone(initialNotes);
  get('nav-drafts').dataset.view='drafts';
  const document={readyState:'loading',getElementById:get,querySelectorAll(selector){return selector==='[data-view]'?[get('nav-drafts')]:[];},createElement(){return new Node();},addEventListener(){}};
  const context=vm.createContext({document,console,TextEncoder,URL,Date,Intl,AbortController,setTimeout,clearTimeout,FieldCaptureModel:M,MPFieldRegistry:C,FieldStopCatalog:S,FieldCapturePhoto:{prepare:async()=>({media:{url:pixel,name:'保持する既存写真.png',mime:'image/png'}})},FieldCaptureStore:{create:()=>({load:async()=>clone(notes),save:async(value,options)=>{assert.equal(options.expectedRevision,notes.revision);notes=M.validateBundle(clone(value));return clone(notes);}})},FieldStopCatalogStore:{create:()=>({load:async()=>clone(state),save:async(value,options)=>{assert.equal(options.expectedRevision,state.revision);writes++;state={schemaVersion:1,revision:state.revision+1,catalog:S.validate(value)};return clone(state);}})},fetch:async(...args)=>{fetches++;return fetcher?fetcher(...args):{ok:true,status:200,text:async()=>JSON.stringify(raw)};},addEventListener(){},scrollTo(){},confirm:()=>true,...extra});
  vm.runInContext(source,context);await context.FieldCaptureUI.init();return {get,context,state:()=>state,writes:()=>writes,fetches:()=>fetches,notes:()=>clone(notes)};
}
test('初回は自動通信せず、公開一覧のプレビュー後に確定したときだけ213件を保存',async()=>{
  const h=await harness();assert.equal(h.fetches(),0);assert.equal(h.writes(),0);
  await h.get('load-public-stop-catalog').fire('click');assert.equal(h.fetches(),1);assert.equal(h.writes(),0);assert.equal(h.get('stop-catalog-preview').hidden,false);assert.match(h.get('stop-catalog-preview-summary').textContent,/現在 0件 → 新しい一覧 213件/);
  await h.get('confirm-stop-catalog').fire('click');assert.equal(h.writes(),1);assert.equal(h.state().catalog.entries.length,213);assert.match(h.get('stop-results-summary').textContent,/213件/);
  await h.get('stop-results').children[0].children[1].fire('click');assert.equal(h.get('mp-id').value,'101');assert.equal(h.get('field-confirmed').checked,false);assert.match(h.get('coordinate-basis').value,/現地で未照合/);
});
test('既存個人カタログは取込取消後も保持し、PCのファイル導線も残す',async()=>{
  const personal=S.validate({format:S.FORMAT,schemaVersion:1,exportedAt:'2026-11-30T00:00:00.000Z',entries:[{municipality:'別地域',service:'テスト便',mpId:'001',name:'個人一覧の地点',lat:null,lon:null,elevationM:null,address:''}]});
  const h=await harness(personal);await h.get('load-public-stop-catalog').fire('click');assert.equal(h.state().catalog.entries[0].municipality,'別地域');assert.equal(h.writes(),0);await h.get('cancel-stop-catalog').fire('click');assert.equal(h.get('stop-catalog-preview').hidden,true);assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries[0].mpId,'001');
  assert.equal(h.get('stop-catalog-file').handlers.change.length,1);
});
test('以前の184地点一覧は213地点のプレビューだけで上書きせず、確定操作で一度だけ更新する',async()=>{
  const old=S.fromPublicData({...raw,stops:raw.stops.filter(stop=>Number(stop.id)<401||Number(stop.id)>429)}),before=JSON.stringify(old);
  assert.equal(old.entries.length,184);const h=await harness(old);assert.equal(h.fetches(),0);assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries.length,184);
  await h.get('load-public-stop-catalog').fire('click');assert.match(h.get('stop-catalog-preview-summary').textContent,/現在 184件 → 新しい一覧 213件/);assert.equal(h.state().catalog.entries.length,184);
  await h.get('cancel-stop-catalog').fire('click');assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries.length,184);
  await h.get('load-public-stop-catalog').fire('click');await h.get('confirm-stop-catalog').fire('click');
  assert.equal(h.writes(),1);assert.equal(h.state().catalog.entries.length,213);assert(h.state().catalog.entries.some(row=>row.mpId==='429'));assert.equal(JSON.stringify(old),before);
});
test('公開一覧読込失敗でも保存済み一覧を失わない',async()=>{
  const personal=S.fromPublicData(raw);const h=await harness(personal,async()=>({ok:false,status:503}));await h.get('load-public-stop-catalog').fire('click');assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries.length,213);assert.match(h.get('stop-catalog-status').textContent,/変更していません/);assert.equal(h.get('confirm-stop-catalog').disabled,true);
});
test('公開一覧を読込中に取消した後、遅れて返った結果をプレビューしない',async()=>{
  let resolve;const h=await harness(null,()=>new Promise(done=>{resolve=done;}));const loading=h.get('load-public-stop-catalog').fire('click');await h.get('cancel-stop-catalog').fire('click');resolve({ok:true,status:200,text:async()=>JSON.stringify(raw)});await loading;assert.equal(h.writes(),0);assert.equal(h.get('stop-catalog-preview').hidden,true);
});
test('現地メモに共通入口と待つ範囲の導線があり、CSPは同一サイト読込だけ許可',()=>{
  const page=fs.readFileSync(path.join(__dirname,'../field/index.html'),'utf8');assert.match(page,/href="waiting.html"/);assert.match(page,/href="\.\.\/\?entry=mobile"/);assert.match(page,/connect-src 'self'/);assert.doesNotMatch(page,/connect-src \*/);
});

test('試験用429の位置注意を一覧JSON往復と選択後のメモへ残し、428には加えない',async()=>{
  const fixture=clone(raw),note='試験用の位置注記';Object.assign(fixture.stops.find(stop=>stop.id==='429'),{positionNote:note,positionReviewRequired:true});
  const catalog=S.fromPublicData(fixture),restored=S.parse(S.stringify(catalog));
  assert.ok(note);assert.equal(restored.entries.find(row=>row.mpId==='429').positionNote,note);assert.equal(restored.entries.find(row=>row.mpId==='428').positionNote,undefined);
  const fields=S.createCaptureFields(restored.entries.find(row=>row.mpId==='429'));
  assert.equal(fields.notes,note);assert.equal(fields.locationReviewRequired,undefined);assert.equal(fields.confirmation,'unconfirmed');assert.equal(S.createCaptureFields(restored.entries.find(row=>row.mpId==='428')).notes,'');
  const h=await harness(restored);h.get('stop-search').value='429';await h.get('stop-search').fire('input');const result=h.get('stop-results');
  const contains=(node,text)=>String(node.textContent||'').includes(text)||(node.children||[]).some(child=>contains(child,text));
  const target=result.children.find(node=>contains(node,'429'));assert(target);await target.children[1].fire('click');
  assert.equal(h.get('mp-id').value,'429');assert.equal(h.get('notes').value,'');assert.equal(h.get('field-confirmed').checked,false);assert.equal(h.get('stop-position-note').hidden,false);assert(h.get('stop-position-note').textContent.includes(note));
  await h.get('save-draft').fire('click');assert.equal(h.notes().entries.length,1);assert(h.notes().entries[0].fields.notes.includes(note));
});

test('429注意の自動付加は既存写真・手入力メモを保ち、428への変更と保存後の再編集でも持ち越さない',async()=>{
  const note='429の位置相違は現地報告・理由未確定。',catalog=S.fromPublicData({schemaVersion:1,stops:[{id:'428',name:'隣の地点',lat:33.8,lon:130.7},{id:'429',name:'位置注意のある地点',lat:33.81,lon:130.71,positionNote:note}]}),h=await harness(catalog);
  const pick=async(ui,id)=>{ui.get('stop-search').value=id;await ui.get('stop-search').fire('input');assert.equal(ui.get('stop-results').children.length,1);await ui.get('stop-results').children[0].children[1].fire('click');};
  h.get('notes').value='残す手入力メモ';h.get('gallery-input').files=[{name:'photo.png'}];await h.get('gallery-input').fire('change');
  await pick(h,'429');assert.equal(h.get('notes').value,'残す手入力メモ');assert.equal(h.get('stop-position-note').hidden,false);
  await h.get('save-draft').fire('click');let fields=h.notes().entries[0].fields;assert(fields.notes.includes(note));assert(fields.notes.includes('残す手入力メモ'));assert.equal(fields.photo.url,pixel);
  await h.get('save-draft').fire('click');assert.equal(h.notes().entries[0].fields.notes.split(note).length,2);
  const restored=await harness(catalog,null,h.notes());await restored.get('nav-drafts').fire('click');const card=restored.get('draft-list').children[0],edit=card.children.find(node=>node.textContent==='編集する');assert(edit);await edit.fire('click');
  assert.equal(restored.get('notes').value,'残す手入力メモ');assert.equal(restored.get('stop-position-note').hidden,false);
  await pick(restored,'428');assert.equal(restored.get('stop-position-note').hidden,true);assert.equal(restored.get('stop-position-note').textContent,'');assert.equal(restored.get('notes').value,'残す手入力メモ');
  await restored.get('save-draft').fire('click');fields=restored.notes().entries[0].fields;assert.equal(fields.mpId,'428');assert.equal(fields.notes,'残す手入力メモ');assert.equal(fields.photo.url,pixel);assert.equal(fields.locationReviewRequired,undefined);
  await pick(restored,'429');restored.get('mp-id').value='428';await restored.get('mp-id').fire('input');assert.equal(restored.get('stop-position-note').hidden,true);
  await restored.get('save-draft').fire('click');assert.equal(restored.notes().entries[0].fields.notes,'残す手入力メモ');
});

test('位置注意は任意2000字で旧一覧の形状・写真なしの境界を保つ',()=>{
  const old=S.fromPublicData({schemaVersion:1,stops:[{id:'428',name:'従来地点',lat:33,lon:130}]}),entry=old.entries[0],before=JSON.stringify(old);
  assert.deepEqual(Object.keys(entry).sort(),['address','elevationM','lat','lon','mpId','municipality','name','service']);assert.equal(S.stringify(S.parse(before)),before);
  const changed=note=>({...old,entries:[{...entry,positionNote:note}]});
  assert.equal(S.validate(changed('注'.repeat(2000))).entries[0].positionNote.length,2000);
  for(const note of ['注'.repeat(2001),null,{},42,'注意\u0000'])assert.throws(()=>S.validate(changed(note)));
  assert.throws(()=>S.validate({...old,entries:[{...entry,photo:{url:'data:image/png;base64,AAAA'}}]}),/未対応/);
  assert.throws(()=>S.validate({...old,entries:[{...entry,locationReviewRequired:true}]}),/未対応/);
});

test('一覧なしの別端末で429保存記録を開き、一覧を後読込して428へ変更しても自動注意を持ち越さない',async()=>{
  const catalog=S.fromPublicData(raw),note=raw.stops.find(stop=>stop.id==='429').positionNote;
  const fields={...S.createCaptureFields(catalog.entries.find(row=>row.mpId==='429')),photo:{url:pixel,name:'保持する既存写真.png',mime:'image/png'},notes:'一般の手入力メモは削除しない\n\n【停留所一覧の位置注意】\n'+note};
  const saved=M.saveDraft(M.empty(),fields),h=await harness(null,null,saved);
  await h.get('nav-drafts').fire('click');await h.get('draft-list').children[0].children.find(node=>node.textContent==='編集する').fire('click');
  assert.equal(h.get('notes').value,'一般の手入力メモは削除しない');assert(h.get('stop-position-note').textContent.includes(note));
  await h.get('save-draft').fire('click');assert.equal(h.notes().entries[0].fields.notes,fields.notes);
  await h.get('load-public-stop-catalog').fire('click');await h.get('confirm-stop-catalog').fire('click');
  h.get('stop-search').value='428';await h.get('stop-search').fire('input');await h.get('stop-results').children[0].children[1].fire('click');
  assert.equal(h.get('stop-position-note').hidden,true);assert.equal(h.get('notes').value,'一般の手入力メモは削除しない');
  await h.get('save-draft').fire('click');const result=h.notes().entries[0].fields;
  assert.equal(result.mpId,'428');assert.equal(result.notes,'一般の手入力メモは削除しない');assert.equal(result.photo.url,pixel);assert.equal(result.locationReviewRequired,undefined);
  assert.equal(saved.entries[0].fields.notes,fields.notes);
});

test('新地域のメモは中間市の保存済み一覧を変えず、サービス名を編集しても明示選択した元番号を保持する',async()=>{
  const R=require('../field/waiting-region-context.js');
  const region={key:'local_a',label:'甲市',datasetSignature:'data-a',stops:[{id:'513',name:'甲市役所',lat:34,lon:131}]};
  const plan={municipalityKey:'local_a',datasetSignature:'data-a',selectedScenario:0,scenarios:[{id:'A',label:'初期案',activeStopIds:['513']}]};
  const local=R.catalog(region,[],plan),existing=M.saveDraft(M.empty(),{municipality:'中間市',service:'のるーとなかま',mpId:'513',name:'中間の既存記録',notes:'元のメモ'});
  const h=await harness(S.fromPublicData(raw),null,existing,{WaitingRegionContext:{read:()=>local,captureFields:R.captureFields}});
  assert.equal(h.get('municipality').value,'甲市');assert.equal(h.get('service').value,'甲市の乗り場');
  assert.equal(h.fetches(),0);assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries.length,213);
  assert.equal(h.get('load-public-stop-catalog').hidden,true);assert.equal(h.get('stop-results').children.length,1);
  await h.get('stop-results').children[0].children[1].fire('click');
  h.get('service').value='甲市の実路線';await h.get('service').fire('input');
  h.get('gallery-input').files=[{name:'photo.png'}];await h.get('gallery-input').fire('change');
  await h.get('save-draft').fire('click');
  const saved=h.notes().entries.find(e=>e.fields.municipality==='甲市').fields;
  assert.equal(saved.service,'甲市の実路線');assert.equal(saved.planLink.municipalityKey,'local_a');assert.equal(saved.planLink.sourceMPId,'513');assert.equal(saved.photo.url,pixel);
  const reopened=await harness(null,null,h.notes(),{WaitingRegionContext:{read:()=>local,captureFields:R.captureFields}});
  await reopened.get('nav-drafts').fire('click');
  const card=reopened.get('draft-list').children.find(n=>n.children.some(child=>String(child.textContent).includes('甲市の実路線')));
  await card.children.find(n=>n.textContent==='編集する').fire('click');await reopened.get('save-draft').fire('click');
  assert.equal(reopened.notes().entries.find(e=>e.fields.municipality==='甲市').fields.planLink.sourceMPId,'513');
  reopened.get('mp-id').value='514';await reopened.get('mp-id').fire('input');await reopened.get('save-draft').fire('click');
  assert.equal(reopened.notes().entries.find(e=>e.fields.municipality==='甲市').fields.planLink,undefined);
  assert.equal(reopened.notes().entries.find(e=>e.fields.municipality==='中間市').fields.notes,'元のメモ');
});
test('新地域の親画面が確認できない場合は中間市の一覧へ切り替えずエラーを示す',async()=>{
  const h=await harness(null,null,M.empty(),{WaitingRegionContext:{read(){throw Error('地域が一致しません');}}});
  assert.match(h.get('status').textContent,/地域が一致/);assert.equal(h.fetches(),0);assert.equal(h.writes(),0);
  assert.equal(h.get('load-public-stop-catalog').handlers.click,undefined);
});

test('新地域メモの自動一覧更新は未保存時に保留し、手動更新でも写真・メモを消さない',async()=>{
  const R=require('../field/waiting-region-context.js'),region={key:'local_a',label:'甲市',stops:[{id:'513',name:'甲市役所',lat:34,lon:131}]};
  let local=R.catalog(region,[]);
  const h=await harness(null,null,M.empty(),{WaitingRegionContext:{read:()=>local,captureFields:R.captureFields}});
  await h.get('stop-results').children[0].children[1].fire('click');
  h.get('gallery-input').files=[{name:'photo.png'}];await h.get('gallery-input').fire('change');h.get('notes').value='入力中のメモ';await h.get('notes').fire('input');
  local=R.catalog({...region,stops:region.stops.concat({id:'514',name:'新しい地点',lat:34.1,lon:131.1})},[]);
  const deferred=await h.context.FieldCaptureUI.refreshCatalog({preserveDraft:true});assert.equal(deferred.reason,'unsaved');assert.equal(h.get('stop-results').children.length,1);
  await h.get('refresh-regional-catalog').fire('click');
  assert.equal(h.get('stop-results').children.length,2);assert.equal(h.get('notes').value,'入力中のメモ');assert.equal(h.get('mp-id').value,'513');assert.equal(h.get('photos').children.length,1);assert.equal(h.writes(),0);assert.equal(h.notes().entries.length,0);
});

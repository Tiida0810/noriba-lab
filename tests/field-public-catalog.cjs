'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../field/mp-field-registry.js');global.MPFieldRegistry=C;
const M=require('../field/field-capture-model.js'),S=require('../field/field-stop-catalog.js');
const raw=JSON.parse(fs.readFileSync(path.join(__dirname,'../public-data/udc2026.json'),'utf8'));
const source=fs.readFileSync(path.join(__dirname,'../field/field-capture-ui.js'),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
class Node {
  constructor(id=''){this.id=id;this.value='';this.checked=false;this.hidden=false;this.children=[];this.handlers={};this.dataset={};this.style={};this.classList={toggle(){}};}
  addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);}
  setAttribute(){} appendChild(node){this.children.push(node);return node;}
  replaceChildren(...nodes){this.children=nodes;} querySelectorAll(){return[];} querySelector(){return null;} focus(){}
  async fire(type){for(const fn of this.handlers[type]||[])await fn({preventDefault(){},target:this});}
}
async function harness(catalog=null,fetcher=null){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);};
  let state={schemaVersion:1,revision:0,catalog:catalog&&clone(catalog)},writes=0,fetches=0;
  const document={readyState:'loading',getElementById:get,querySelectorAll(){return[];},createElement(){return new Node();},addEventListener(){}};
  const context=vm.createContext({document,console,TextEncoder,URL,Date,Intl,AbortController,setTimeout,clearTimeout,FieldCaptureModel:M,MPFieldRegistry:C,FieldStopCatalog:S,FieldCapturePhoto:{},FieldCaptureStore:{create:()=>({load:async()=>M.empty()})},FieldStopCatalogStore:{create:()=>({load:async()=>clone(state),save:async(value,options)=>{assert.equal(options.expectedRevision,state.revision);writes++;state={schemaVersion:1,revision:state.revision+1,catalog:S.validate(value)};return clone(state);}})},fetch:async(...args)=>{fetches++;return fetcher?fetcher(...args):{ok:true,status:200,text:async()=>JSON.stringify(raw)};},addEventListener(){},scrollTo(){},confirm:()=>true});
  vm.runInContext(source,context);await context.FieldCaptureUI.init();return {get,context,state:()=>state,writes:()=>writes,fetches:()=>fetches};
}
test('初回は自動通信せず、公開一覧のプレビュー後に確定したときだけ184件を保存',async()=>{
  const h=await harness();assert.equal(h.fetches(),0);assert.equal(h.writes(),0);
  await h.get('load-public-stop-catalog').fire('click');assert.equal(h.fetches(),1);assert.equal(h.writes(),0);assert.equal(h.get('stop-catalog-preview').hidden,false);assert.match(h.get('stop-catalog-preview-summary').textContent,/現在 0件 → 新しい一覧 184件/);
  await h.get('confirm-stop-catalog').fire('click');assert.equal(h.writes(),1);assert.equal(h.state().catalog.entries.length,184);assert.match(h.get('stop-results-summary').textContent,/184件/);
  await h.get('stop-results').children[0].children[1].fire('click');assert.equal(h.get('mp-id').value,'101');assert.equal(h.get('field-confirmed').checked,false);assert.match(h.get('coordinate-basis').value,/現地で未照合/);
});
test('既存個人カタログは取込取消後も保持し、PCのファイル導線も残す',async()=>{
  const personal=S.validate({format:S.FORMAT,schemaVersion:1,exportedAt:'2026-11-30T00:00:00.000Z',entries:[{municipality:'別地域',service:'テスト便',mpId:'001',name:'個人一覧の地点',lat:null,lon:null,elevationM:null,address:''}]});
  const h=await harness(personal);await h.get('load-public-stop-catalog').fire('click');assert.equal(h.state().catalog.entries[0].municipality,'別地域');assert.equal(h.writes(),0);await h.get('cancel-stop-catalog').fire('click');assert.equal(h.get('stop-catalog-preview').hidden,true);assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries[0].mpId,'001');
  assert.equal(h.get('stop-catalog-file').handlers.change.length,1);
});
test('公開一覧読込失敗でも保存済み一覧を失わない',async()=>{
  const personal=S.fromPublicData(raw);const h=await harness(personal,async()=>({ok:false,status:503}));await h.get('load-public-stop-catalog').fire('click');assert.equal(h.writes(),0);assert.equal(h.state().catalog.entries.length,184);assert.match(h.get('stop-catalog-status').textContent,/変更していません/);assert.equal(h.get('confirm-stop-catalog').disabled,true);
});
test('公開一覧を読込中に取消した後、遅れて返った結果をプレビューしない',async()=>{
  let resolve;const h=await harness(null,()=>new Promise(done=>{resolve=done;}));const loading=h.get('load-public-stop-catalog').fire('click');await h.get('cancel-stop-catalog').fire('click');resolve({ok:true,status:200,text:async()=>JSON.stringify(raw)});await loading;assert.equal(h.writes(),0);assert.equal(h.get('stop-catalog-preview').hidden,true);
});
test('現地メモに共通入口と待つ範囲の導線があり、CSPは同一サイト読込だけ許可',()=>{
  const page=fs.readFileSync(path.join(__dirname,'../field/index.html'),'utf8');assert.match(page,/href="waiting.html"/);assert.match(page,/href="\.\.\/\?entry=mobile"/);assert.match(page,/connect-src 'self'/);assert.doesNotMatch(page,/connect-src \*/);
});

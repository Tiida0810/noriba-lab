const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
require('../field/mp-field-registry.js');
const repo=path.resolve(__dirname,'..'),M=require(path.join(repo,'field/waiting-area-model.js')),UI=require(path.join(repo,'field/waiting-area-ui.js'));
const stops=M.catalog(JSON.parse(fs.readFileSync(path.join(repo,'public-data/udc2026.json'),'utf8')));
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
const clone=value=>JSON.parse(JSON.stringify(value));
function record(id){const r=M.blank(stops.find(s=>s.id===id));r.photo={dataUrl:pixel,width:1,height:1};r.polygon={space:'normalized-photo',closed:true,points:[{x:.1,y:.1},{x:.8,y:.1},{x:.8,y:.8},{x:.1,y:.8}]};return r;}
function store(){const rows=new Map();return {rows,async get(id){return rows.has(id)?clone(rows.get(id)):null;},async save(record,revision){const old=rows.get(record.stop.id);if((old?.revision||0)!==revision)throw Error('更新が競合しました');const next={revision:revision+1,record:clone(record)};rows.set(record.stop.id,next);return clone(next);},async list(){return [...rows.values()].map(r=>({id:r.record.stop.id,name:r.record.stop.name,revision:r.revision,updatedAt:r.record.updatedAt}));}};}
function session(overrides={}){const storage=overrides.store||store();return {storage,editor:UI.createSession({model:M,store:storage,stops,ask:()=>true,...overrides})};}

test('no fixed MP initially; 513 and 641 keep separate photos, geometry and revisions after save/reload',async()=>{
  const {storage,editor}=session();assert.equal(editor.snapshot().record,null);
  await editor.importFrom(async()=>JSON.stringify(record('513')));await editor.save();
  await editor.select('641');assert.equal(editor.snapshot().record.photo,null);assert.equal(editor.snapshot().revision,0);
  await editor.importFrom(async()=>JSON.stringify(record('641')));editor.mutate(r=>r.landmark='第二の地点');await editor.save();
  await editor.select('513');assert.equal(editor.snapshot().record.stop.id,'513');assert.equal(editor.snapshot().record.landmark,'');
  assert.equal(editor.snapshot().revision,1);assert.equal(editor.snapshot().dirty,false);assert.equal(storage.rows.size,2);
});
test('declining a dirty MP switch leaves all edits and the current MP intact',async()=>{
  const {editor}=session({ask:()=>false});await editor.select('513');editor.mutate(r=>r.description='未保存');
  const before=editor.snapshot();assert.equal(await editor.select('641'),false);assert.deepEqual(editor.snapshot(),before);
});
test('saving failure leaves dirty content available for JSON export and never advances revision',async()=>{
  const storage=store();storage.save=async()=>{throw Error('容量不足');};const {editor}=session({store:storage});
  await editor.importFrom(async()=>JSON.stringify(record('513')));const before=editor.snapshot();
  await assert.rejects(editor.save(),/容量不足/);assert.deepEqual(editor.snapshot(),before);assert.equal(editor.exportRecord().stop.id,'513');
});
test('busy persistence rejects edits, imports and MP switches until its result is confirmed',async()=>{
  const storage=store();let finish;storage.save=(r,revision)=>new Promise(resolve=>{finish=()=>resolve({revision:revision+1,record:r});});
  const {editor}=session({store:storage});await editor.importFrom(async()=>JSON.stringify(record('513')));const pending=editor.save();
  assert.equal(editor.snapshot().busy,true);assert.throws(()=>editor.mutate(r=>r.landmark='変更'),/処理/);await assert.rejects(editor.select('641'),/処理/);await assert.rejects(editor.importFrom(async()=>''),/処理/);
  finish();await pending;assert.equal(editor.snapshot().dirty,false);assert.equal(editor.snapshot().record.stop.id,'513');
});
test('revision conflict keeps the newer stored record and the unsaved editor record separate',async()=>{
  const {editor,storage}=session();await editor.importFrom(async()=>JSON.stringify(record('513')));await editor.save();
  const newer=record('513');newer.landmark='別の画面の変更';storage.rows.set('513',{revision:2,record:newer});
  editor.mutate(r=>r.landmark='この画面の変更');await assert.rejects(editor.save(),/競合/);
  assert.equal(editor.snapshot().revision,1);assert.equal(editor.snapshot().dirty,true);assert.equal(storage.rows.get('513').record.landmark,'別の画面の変更');
});
test('a successful JSON import does not overwrite storage until explicit save',async()=>{
  const {editor,storage}=session();await editor.importFrom(async()=>JSON.stringify(record('513')));
  assert.equal(editor.snapshot().dirty,true);assert.equal(storage.rows.size,0);assert.equal(editor.snapshot().record.stop.id,'513');
});
test('malformed JSON or photo decoding failures preserve the previously open record',async()=>{
  const {editor}=session();await editor.select('513');const before=editor.snapshot();await assert.rejects(editor.importFrom(async()=>'{'),/JSON/);assert.deepEqual(editor.snapshot(),before);
  const other=session({verifyPhoto:async()=>{throw Error('写真のサイズ不一致');}});await other.editor.select('513');const keep=other.editor.snapshot();await assert.rejects(other.editor.importFrom(async()=>JSON.stringify(record('641'))),/サイズ/);assert.deepEqual(other.editor.snapshot(),keep);
});
test('photo replacement resets geometry/evidence but preserves the selected MP; preparation failure loses no data',async()=>{
  const {editor}=session();const r=record('641');Object.assign(r,{confirmation:'recorded',confirmedBy:'確認相手',confirmedAt:'2026-11-30',confirmationSource:'検証記録'});
  await editor.importFrom(async()=>JSON.stringify(r));const before=editor.snapshot();await assert.rejects(editor.replacePhoto({},async()=>{throw Error('写真失敗');}),/写真失敗/);assert.deepEqual(editor.snapshot(),before);
  await editor.replacePhoto({},async()=>({media:{url:pixel},width:1,height:1}));const after=editor.snapshot();assert.equal(after.record.stop.id,'641');assert.equal(after.record.polygon.closed,false);assert.equal(after.record.polygon.points.length,0);assert.equal(after.record.confirmedBy,'');assert.equal(after.record.confirmation,'unconfirmed');assert.equal(after.dirty,true);
});
test('unreadable storage permits creating a JSON record without pretending existing records are absent',async()=>{
  const storage=store();storage.get=async()=>{throw Error('端末保存を利用できません');};const {editor}=session({store:storage});
  await editor.select('513');assert.equal(editor.snapshot().record.stop.id,'513');assert.match(editor.snapshot().storageWarning,/保存済み記録を確認できない/);assert.equal(editor.snapshot().revision,0);
});

test('reusing a registered photo preserves bytes and position but clears the previous photo annotations',async()=>{
  const {editor,storage}=session(),old=record('641');
  Object.assign(old,{landmark:'前の目印',description:'前の写真の説明',confirmation:'recorded',confirmedBy:'担当',confirmedAt:'2026-11-30',confirmationSource:'前の確認'});
  await editor.importFrom(async()=>JSON.stringify(old));
  const media={url:pixel,name:'既存.png',mime:'image/png',capturePosition:{lat:33.81,lon:130.73,observedAt:'2026-11-22',basis:'元の記録'},processingNote:'既存の処理説明'};
  const beforeMedia=clone(media);
  await editor.replacePhoto({stopId:'641'},async()=>({media,width:1,height:1,photoDate:'2026-11-21'}));
  const next=editor.snapshot().record;
  assert.equal(next.photo.dataUrl,pixel);assert.deepEqual(next.photo.capturePosition,media.capturePosition);assert.equal(next.photo.processingNote,media.processingNote);assert.equal(next.photoDate,'2026-11-21');
  assert.equal(next.landmark,'');assert.equal(next.description,'');assert.equal(next.confirmation,'unconfirmed');assert.equal(next.confirmedBy,'');assert.deepEqual(next.polygon.points,[]);
  assert.deepEqual(media,beforeMedia);assert.equal(storage.rows.size,0);
});

test('registered photo preparation locks MP changes and retains the old record when decoding fails',async()=>{
  const {editor}=session();await editor.importFrom(async()=>JSON.stringify(record('641')));const before=editor.snapshot();
  let rejectPhoto;const loading=editor.replacePhoto({},()=>new Promise((_,reject)=>{rejectPhoto=reject;}));
  assert.equal(editor.snapshot().busy,true);await assert.rejects(editor.select('625'),/処理/);assert.throws(()=>editor.mutate(r=>r.landmark='別の内容'),/処理/);
  rejectPhoto(Error('登録写真を開けません'));await assert.rejects(loading,/登録写真/);assert.deepEqual(editor.snapshot(),before);
});

test('declining photo replacement does not read the candidate or change the previous record',async()=>{
  const {editor}=session({ask:()=>false});await editor.select('641');
  await editor.replacePhoto({},async()=>({media:{url:pixel},width:1,height:1}));const before=editor.snapshot();let reads=0;
  assert.equal(await editor.replacePhoto({},async()=>{reads++;return {media:{url:pixel},width:1,height:1};}),false);
  assert.equal(reads,0);assert.deepEqual(editor.snapshot(),before);
});
test('photo clicks bubble from the image, empty SVG and drawn SVG child to one shared stage listener',()=>{
  class Node extends EventTarget { constructor(parent=null){super();this.parent=parent;} dispatchEvent(event){const result=super.dispatchEvent(event);if(event.bubbles&&this.parent)this.parent.dispatchEvent(event);return result;} }
  const stage=new Node(),image=new Node(stage),overlay=new Node(stage),polygon=new Node(overlay),points=[];
  image.hidden=false;image.getBoundingClientRect=()=>({left:100,top:200,width:200,height:100});
  const unbind=UI.bindPhotoStage(stage,image,point=>points.push(point));
  function click(target,x,y){const event=new Event('click',{bubbles:true});Object.defineProperties(event,{clientX:{value:x},clientY:{value:y}});target.dispatchEvent(event);}
  click(image,150,225);click(overlay,200,250);click(polygon,250,275);
  assert.deepEqual(points,[{x:.25,y:.25},{x:.5,y:.5},{x:.75,y:.75}]);
  unbind();click(image,150,225);assert.equal(points.length,3);
});
test('the stage ignores clicks outside the actual image, before photo display, and with an empty image box',()=>{
  const stage=new EventTarget(),image={hidden:false,getBoundingClientRect:()=>({left:100,top:200,width:200,height:100})},points=[];
  UI.bindPhotoStage(stage,image,point=>points.push(point));
  function click(x,y){const event=new Event('click');Object.defineProperties(event,{clientX:{value:x},clientY:{value:y}});stage.dispatchEvent(event);}
  click(99,250);click(150,301);click(150,199);click(301,250);assert.equal(points.length,0);
  image.hidden=true;click(150,250);image.hidden=false;image.getBoundingClientRect=()=>({left:100,top:200,width:0,height:100});click(150,250);assert.equal(points.length,0);
});
test('all UI IDs, deferred scripts and compatible input limits exist',()=>{
  const html=fs.readFileSync(path.join(repo,'field/waiting.html'),'utf8'),source=fs.readFileSync(path.join(repo,'field/waiting-area-ui.js'),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  for(const match of source.matchAll(/\$\('(wa-[^']+)'\)/g))assert.ok(ids.has(match[1]),match[1]);
  for(const match of html.matchAll(/<script src="([^"]+)" defer>/g))assert.ok(fs.existsSync(path.join(repo,'field',match[1].split('?')[0])),match[1]);
  assert.match(html,/id="wa-landmark"[^>]*maxlength="160"/);assert.match(html,/id="wa-description"[^>]*maxlength="600"/);
});
test('the enabled management link follows the currently selected MP and requires explicit import/publication',()=>{
  const link={hidden:true,href:'',removeAttribute(key){delete this[key];}},status={textContent:''};
  for(const id of ['513','641','607']){
    UI.updatePublicLink(link,status,stops.find(s=>s.id===id));
    assert.equal(link.hidden,false);assert.equal(link.href,'https://noriba607-photo-pilot.berry-crown-1982.chatgpt.site/?stop='+id);
    assert.match(status.textContent,/サインイン後/);assert.match(status.textContent,/専用JSON/);assert.match(status.textContent,/リンクを開くだけでは公開されません/);
  }
});
test('clearing or invalidating a selected MP removes the previously prepared management URL',()=>{
  const link={hidden:false,href:'stale',removeAttribute(key){delete this[key];}},status={textContent:''};
  UI.updatePublicLink(link,status,null);assert.equal(link.hidden,true);assert.equal(link.href,undefined);
  UI.updatePublicLink(link,status,{id:'641&other=1'});assert.equal(link.hidden,true);assert.equal(link.href,undefined);
});

test('catalog summary counts all 213 registered stops without claiming current operating or waiting positions are verified',()=>{
  const data={totalPlanned:213,stops:stops.map(stop=>({id:stop.id,locationReviewRequired:stop.id==='205',photos:[{url:'public-data/photos/'+stop.id+'.jpg'},{url:'public-data/photos/'+stop.id+'-02.jpg'}]}))};
  data.stops.find(stop=>stop.id==='220').photos.push({url:'public-data/photos/220-03.jpg'});
  assert.equal(stops.length,213);const summary=UI.catalogSummary(data,stops);assert.match(summary,/213地点・公開写真 427枚/);assert.doesNotMatch(summary,/全市.*網羅した一覧ではありません/);assert.match(summary,/現在|運行|待つ場所/);
  data.stops[0].photos.push({url:data.stops[0].photos[0].url},{url:'https://example.com/a.jpg'},{url:'public-data/photos/999.jpg'});
  assert.equal(UI.catalogSummary(data,stops),summary);
});

test('試験用429の注意は保存・再読込で残り、428へ選び直すと混入しない',async()=>{
  const stops=clone(M.catalog(require('../public-data/udc2026.json')));Object.assign(stops.find(s=>s.id==='429'),{positionNote:'試験用の位置注記',positionReviewRequired:true});
  const {storage,editor}=session({stops});const value=record('429');value.description='操作確認用の範囲';
  await editor.importFrom(async()=>JSON.stringify(value));await editor.save();
  const fresh=session({store:storage,stops}).editor;await fresh.select('429');
  assert.equal(fresh.snapshot().record.stop.positionNote,stops.find(stop=>stop.id==='429').positionNote);assert.equal(fresh.snapshot().record.stop.positionReviewRequired,true);
  await fresh.select('428');assert.equal(fresh.snapshot().record.stop.positionNote,undefined);assert.equal(fresh.snapshot().record.stop.positionReviewRequired,undefined);assert.equal(fresh.snapshot().record.photo,null);
  assert.equal(storage.rows.get('429').record.description,'操作確認用の範囲');
});

test('MP109 can use either selected photo without inheriting old geometry, evidence or another MP',async()=>{
  const {editor}=session();await editor.select('109');
  await editor.replacePhoto({url:'109.jpg'},async()=>({media:{url:pixel,name:'109 看板'},width:1,height:1}));
  editor.mutate(r=>{r.polygon={space:'normalized-photo',closed:true,points:[{x:.1,y:.1},{x:.8,y:.1},{x:.1,y:.8}]};r.landmark='旧写真の目印';r.confirmation='recorded';r.confirmedBy='以前の確認';});
  await editor.replacePhoto({url:'109-02.jpg'},async()=>({media:{url:pixel,name:'109 周辺'},width:1,height:1}));
  const r=editor.snapshot().record;assert.equal(r.stop.id,'109');assert.equal(r.photo.name,'109 周辺');assert.equal(r.polygon.closed,false);assert.deepEqual(r.polygon.points,[]);assert.equal(r.landmark,'');assert.equal(r.confirmation,'unconfirmed');assert.equal(r.confirmedBy,'');
});

// Run the actual UI event handlers against a small DOM. Native details toggles
// are queued/coalesced, so a synchronous-only state test cannot cover this flow.
async function presentationHarness(){
  const storage=store(),nodes=new Map(),all=[];let document,confirmation=true,prepare=async()=>({media:{url:pixel},width:1,height:1});
  class Node{
    constructor(tag,id=''){this.tagName=tag.toLowerCase();this.id=id;this.children=[];this.handlers={};this.attributes={};this.dataset={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.clientWidth=390;this.files=[];this._open=false;this.toggleQueued=false;all.push(this);}
    set open(value){value=!!value;if(value===this._open)return;this._open=value;if(!this.toggleQueued){this.toggleQueued=true;queueMicrotask(()=>{this.toggleQueued=false;for(const fn of this.handlers.toggle||[])fn({target:this});});}}
    get open(){return this._open;}
    addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);}
    removeEventListener(type,fn){this.handlers[type]=(this.handlers[type]||[]).filter(x=>x!==fn);}
    setAttribute(key,value){this.attributes[key]=String(value);if(key==='value')this.value=String(value);}
    getAttribute(key){return Object.hasOwn(this.attributes,key)?this.attributes[key]:null;}
    removeAttribute(key){delete this.attributes[key];}
    toggleAttribute(key,value){if(value)this.setAttribute(key,'');else this.removeAttribute(key);}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;}
    focus(){document.activeElement=this;}
    scrollIntoView(){} remove(){} click(){}
    getBoundingClientRect(){return {left:0,top:0,width:100,height:100};}
    async fire(type,event={}){for(const fn of this.handlers[type]||[])await fn({target:this,preventDefault(){},...event});await new Promise(resolve=>setImmediate(resolve));}
  }
  const html=fs.readFileSync(path.join(repo,'field/waiting.html'),'utf8');
  for(const m of html.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*\bid="([^"]+)"[^>]*>/gi))nodes.set(m[2],new Node(m[1],m[2]));
  const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id);};
  const moves=['0,-1','-1,0','1,0','0,1'].map(move=>{const n=new Node('button');n.dataset.waMove=move;return n;});
  const descendants=n=>n.children.flatMap(child=>[child,...descendants(child)]);
  document={readyState:'loading',activeElement:null,body:new Node('body'),getElementById:get,createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag),addEventListener(){},querySelectorAll(selector){
    if(selector==='[data-wa-move]')return moves;
    if(selector==='#wa-photo-choices button')return descendants(get('wa-photo-choices')).filter(n=>n.tagName==='button');
    if(selector==='input,select,textarea,button')return all.filter(n=>['input','select','textarea','button'].includes(n.tagName));
    if(selector==='a')return all.filter(n=>n.tagName==='a');
    throw Error('Unexpected selector '+selector);
  }};
  class Image{constructor(){this.naturalWidth=this.naturalHeight=1;}set src(value){if(value)queueMicrotask(()=>this.onload&&this.onload());}}
  const ctx=vm.createContext({document,Image,WaitingAreaModel:M,WaitingAreaStore:{create:()=>storage},WaitingPhotoSources:{create:()=>({list:async()=>({photos:[],warnings:[]})})},FieldCapturePhoto:{prepare:(...args)=>prepare(...args)},confirm:()=>confirmation,fetch:async()=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(repo,'public-data/udc2026.json'),'utf8'))}),addEventListener(){},setTimeout,clearTimeout,URL,Blob,console});
  vm.runInContext(fs.readFileSync(path.join(repo,'field/waiting-area-ui.js'),'utf8'),ctx);await ctx.WaitingAreaUI.init();
  const registered=record('625');Object.assign(registered,{confirmation:'recorded',confirmedBy:'検証相手',confirmedAt:'2026-11-30',confirmationSource:'検証用の回答'});
  storage.rows.set('625',{revision:1,record:registered});storage.rows.set('109',{revision:1,record:record('109')});
  async function choose(id){get('wa-stop').value=id;await get('wa-stop').fire('change');}
  async function open(value){get('wa-adjust').open=value;await new Promise(resolve=>setImmediate(resolve));}
  async function importText(text){get('wa-import').files=[{size:Buffer.byteLength(text),text:async()=>text}];await get('wa-import').fire('change');}
  const markers=()=>get('wa-overlay').children.filter(n=>['circle','text'].includes(n.tagName));
  const polygon=()=>get('wa-overlay').children.filter(n=>n.tagName==='polygon').map(n=>n.attributes.points);
  await choose('625');return {api:ctx.WaitingAreaUI,get,storage,moves,document,choose,open,importText,markers,polygon,setConfirm:value=>{confirmation=value;},setPrepare:value=>{prepare=value;}};
}

test('closed-photo markers appear only while adjustment is open; async toggles preserve data and focus',async()=>{
  const h=await presentationHarness(),before=JSON.stringify(h.storage.rows.get('625')),points=h.polygon(),saved=h.get('wa-save-state').textContent;
  assert.equal(h.markers().length,0);assert.match(h.get('wa-drawing-help').textContent,/番号を隠して/);
  const details=h.get('wa-adjust');details.focus();await h.open(true);assert.equal(h.markers().length,8);assert.match(h.get('wa-drawing-help').textContent,/矢印/);
  details.open=false;details.open=true;details.open=false;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.markers().length,0);assert.equal(h.document.activeElement,details);assert.deepEqual(h.polygon(),points);assert.equal(h.get('wa-save-state').textContent,saved);assert.equal(h.get('wa-confirmation').value,'recorded');assert.equal(JSON.stringify(h.storage.rows.get('625')),before);
});

test('drawing retains markers; closing a valid polygon closes adjustment and hides them immediately',async()=>{
  const h=await presentationHarness();await h.get('wa-undo').fire('click');
  assert.equal(h.get('wa-adjust').open,false);assert.equal(h.markers().length,6);assert.match(h.get('wa-drawing-help').textContent,/順に押し/);
  await h.open(true);await h.get('wa-close-polygon').fire('click');
  assert.equal(h.get('wa-adjust').open,false);assert.equal(h.markers().length,0);assert.equal(h.get('wa-confirmation').value,'unconfirmed');assert.match(h.get('wa-save-state').textContent,/未保存/);
});

test('successful save closes adjustment, while failed save preserves the visible editing controls and draft',async()=>{
  const h=await presentationHarness();await h.open(true);await h.get('wa-save').fire('click');
  assert.equal(h.get('wa-adjust').open,false);assert.equal(h.markers().length,0);assert.equal(h.storage.rows.get('625').revision,2);
  await h.open(true);h.get('wa-landmark').value='未保存の目印';await h.get('wa-landmark').fire('input');const points=h.polygon();
  h.storage.save=async()=>{throw Error('容量不足');};await h.get('wa-save').fire('click');
  assert.equal(h.get('wa-adjust').open,true);assert.equal(h.markers().length,8);assert.deepEqual(h.polygon(),points);assert.equal(h.get('wa-landmark').value,'未保存の目印');assert.match(h.get('wa-save-state').textContent,/未保存/);assert.equal(h.storage.rows.get('625').revision,2);assert.match(h.get('wa-message').textContent,/容量不足/);
});

test('MP switch cancellation or invalid saved record keeps adjustment open; successful switch closes it',async()=>{
  const h=await presentationHarness();await h.open(true);h.get('wa-landmark').value='変更';await h.get('wa-landmark').fire('input');h.setConfirm(false);
  await h.choose('109');assert.equal(h.get('wa-adjust').open,true);assert.equal(h.get('wa-stop').value,'625');assert.equal(h.markers().length,8);
  h.setConfirm(true);h.storage.rows.get('109').record.photo.width=2;await h.choose('109');
  assert.equal(h.get('wa-adjust').open,true);assert.equal(h.get('wa-stop').value,'625');assert.equal(h.get('wa-landmark').value,'変更');
  h.storage.rows.get('109').record.photo.width=1;await h.choose('109');assert.equal(h.get('wa-adjust').open,false);assert.equal(h.get('wa-stop').value,'109');assert.equal(h.markers().length,0);
});

test('reload and import close adjustment only after valid records finish loading',async()=>{
  const h=await presentationHarness();await h.open(true);h.storage.rows.get('625').record.photo.width=2;
  await h.get('wa-reload').fire('click');assert.equal(h.get('wa-adjust').open,true);assert.equal(h.markers().length,8);
  h.storage.rows.get('625').record.photo.width=1;await h.get('wa-reload').fire('click');assert.equal(h.get('wa-adjust').open,false);assert.equal(h.markers().length,0);
  await h.open(true);await h.importText('{broken');assert.equal(h.get('wa-adjust').open,true);assert.equal(h.get('wa-stop').value,'625');
  await h.importText(JSON.stringify(record('109')));assert.equal(h.get('wa-adjust').open,false);assert.equal(h.get('wa-stop').value,'109');assert.equal(h.markers().length,0);
});

test('photo replacement failure preserves adjustment; successful replacement closes it and clears old points',async()=>{
  const h=await presentationHarness();await h.open(true);const points=h.polygon();
  h.setPrepare(async()=>{throw Error('写真を開けません');});h.get('wa-photo').files=[{}];await h.get('wa-photo').fire('change');
  assert.equal(h.get('wa-adjust').open,true);assert.equal(h.markers().length,8);assert.deepEqual(h.polygon(),points);assert.equal(h.get('wa-confirmation').value,'recorded');
  h.setPrepare(async()=>({media:{url:pixel},width:1,height:1}));h.get('wa-photo').files=[{}];await h.get('wa-photo').fire('change');
  assert.equal(h.get('wa-adjust').open,false);assert.equal(h.markers().length,0);assert.equal(h.get('wa-confirmation').value,'unconfirmed');assert.deepEqual(h.polygon(),[]);
});

test('moving a selected point still clears old confirmation; closing controls preserves the changed shape',async()=>{
  const h=await presentationHarness();await h.open(true);const original=h.polygon();
  await h.get('wa-points').children[0].fire('click');await h.moves[2].fire('click');
  const moved=h.polygon();assert.notDeepEqual(moved,original);assert.equal(h.get('wa-confirmation').value,'unconfirmed');assert.equal(h.get('wa-confirmedBy').value,'');assert.equal(h.get('wa-adjust').open,true);assert.equal(h.markers().length,8);
  await h.open(false);assert.equal(h.markers().length,0);assert.deepEqual(h.polygon(),moved);assert.match(h.get('wa-save-state').textContent,/未保存/);
});

test('catalog refresh defers while a waiting area is unsaved and preserves the saved selection on explicit refresh',async()=>{
  const h=await presentationHarness();h.get('wa-landmark').value='消さない未保存メモ';await h.get('wa-landmark').fire('input');
  const shape=h.polygon(),result=await h.api.refreshCatalog({preserveDraft:true});
  assert.equal(result.ok,false);assert.equal(result.reason,'unsaved');assert.equal(h.get('wa-landmark').value,'消さない未保存メモ');assert.deepEqual(h.polygon(),shape);assert.match(h.get('wa-catalog-update-status').textContent,/保留/);
  h.setConfirm(false);await h.get('wa-refresh-catalog').fire('click');assert.equal(h.get('wa-landmark').value,'消さない未保存メモ');
  await h.get('wa-save').fire('click');const refreshed=await h.api.refreshCatalog({preserveDraft:true});
  assert.equal(refreshed.ok,true);assert.equal(h.get('wa-stop').value,'625');assert.equal(h.get('wa-landmark').value,'消さない未保存メモ');assert.deepEqual(h.polygon(),shape);
});

test('parent handoff keeps the same stop draft and rejects another municipality or service',async()=>{
  const h=await presentationHarness();h.get('wa-landmark').value='スマホで編集中';await h.get('wa-landmark').fire('input');
  const same=await h.api.selectStop({municipality:'中間市',mpId:'625'});
  assert.equal(same.ok,true);assert.equal(same.preserved,true);assert.equal(h.get('wa-landmark').value,'スマホで編集中');
  assert.equal((await h.api.selectStop({municipality:'別自治体',mpId:'109'})).ok,false);
  assert.equal((await h.api.selectStop({municipality:'中間市',service:'別サービス',mpId:'109'})).ok,false);
  assert.equal(h.get('wa-stop').value,'625');assert.equal(h.get('wa-landmark').value,'スマホで編集中');
});

test('parent handoff respects cancellation of a different stop while the photo record is unsaved',async()=>{
  const h=await presentationHarness();h.get('wa-landmark').value='消さない';await h.get('wa-landmark').fire('input');h.setConfirm(false);
  const cancelled=await h.api.selectStop({municipality:'中間市',mpId:'109'});
  assert.equal(cancelled.ok,false);assert.equal(h.get('wa-stop').value,'625');assert.equal(h.get('wa-landmark').value,'消さない');
  h.setConfirm(true);assert.equal((await h.api.selectStop({municipality:'中間市',mpId:'109'})).ok,true);assert.equal(h.get('wa-stop').value,'109');
});

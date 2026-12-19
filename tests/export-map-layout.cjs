'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../field/mp-field-registry.js'),P=require('../public-field-export.js');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function moduleSource(api){const at=html.indexOf('global.'+api+'=');assert.ok(at>=0);const start=html.lastIndexOf('\n(function',at)+1,end=html.indexOf(';',html.indexOf('\n})(',at))+1;return html.slice(start,end);}
const context=vm.createContext({console,TextEncoder,TextDecoder,URL,Date,Buffer,AbortController,setTimeout,clearTimeout,MPFieldRegistry:C,ReadableData:{render:()=>'',install:function install(w){w.ReadableData={render:()=>''};}}});
for(const name of ['MPFieldMapViewer','MPFieldMapExport','MPFieldMapDownload'])vm.runInContext(moduleSource(name),context,{filename:name});
const catalog=JSON.parse(fs.readFileSync(path.join(__dirname,'../public-data/udc2026.json'),'utf8'));
const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
const workspacePromise=P.prepareWorkspace(catalog,{baseURL:'https://tiida0810.github.io/noriba-lab/',registry:C,loadPhoto:async photo=>'data:image/png;base64,'+Buffer.from(photo.url).toString('base64')}).then(result=>result.workspace);
const parse=result=>JSON.parse(result.html.match(/<script id="mp-field-map-payload" type="application\/json">([\s\S]*?)<\/script>/)[1]);
function harness(payload,width=930,height=470){
 const nodes=new Map(),classes=new Set();let observe;
 const make=id=>({id,value:'',innerHTML:'',textContent:'',checked:false,disabled:false,attributes:{},handlers:{},addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);},setAttribute(k,v){this.attributes[k]=v;},fire(type){for(const fn of this.handlers[type]||[])fn({target:this});}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id);};
 get('fm-map').clientWidth=width;get('fm-map').clientHeight=height;
 const doc={defaultView:{MPFieldRegistry:C,ReadableData:{render:()=>''},ResizeObserver:class{constructor(fn){observe=fn;}observe(){}},addEventListener(){}},body:{classList:{toggle(name,on){on?classes.add(name):classes.delete(name);}}},getElementById:get,querySelectorAll(){return[];},addEventListener(){}};
 const api=context.MPFieldMapViewer.run(payload,doc,C.waitingPhotoHTML);
 return {api,get,classes,resize(w,h){get('fm-map').clientWidth=w;get('fm-map').clientHeight=h;observe();}};
}
function assertFills(model){const xs=model.points.map(p=>p.x),ys=model.points.map(p=>p.y),spanX=Math.max(...xs)-Math.min(...xs),spanY=Math.max(...ys)-Math.min(...ys);assert.ok(Math.min(...xs)>=47.9);assert.ok(Math.max(...xs)<=model.width-47.9);assert.ok(Math.min(...ys)>=43.9);assert.ok(Math.max(...ys)<=model.height-43.9);assert.ok(Math.abs(spanX-(model.width-96))<.01||Math.abs(spanY-(model.height-88))<.01,'fit should fill available width or height without integer-zoom slack');}

test('213MP fits actual wide and tall viewports without a fixed 900x460 letterbox',async()=>{
 const payload=parse(context.MPFieldMapExport.build(await workspacePromise));
 for(const [w,h] of [[930,470],[1150,650],[370,420],[600,220]]){const t=harness(payload,w,h),model=t.api.getMapModel();assert.equal(model.points.length,213);assert.equal(model.width,w);assert.equal(model.height,h);assertFills(model);assert.match(t.get('fm-map').innerHTML,new RegExp('viewBox="0 0 '+w+' '+h+'"'));}
});
test('resizing a fitted map recomputes extent and preserves selected MP and embedded photos',async()=>{
 const payload=parse(context.MPFieldMapExport.build(await workspacePromise)),t=harness(payload),selected=t.api.getState().selected;
 t.resize(1320,690);assertFills(t.api.getMapModel());assert.equal(t.api.getState().selected,selected);assert.match(t.get('fm-detail').innerHTML,/data:image\/png/);
 t.get('fm-expand').fire('click');assert.equal(t.api.getState().expanded,true);assert.ok(t.classes.has('fm-map-expanded'));assert.equal(t.get('fm-expand').textContent,'写真・詳細に戻る');t.get('fm-expand').fire('click');assert.equal(t.api.getState().expanded,false);assert.equal(t.api.getState().selected,selected);
});
test('manual zoom and MP selection survive resize while full extent is explicitly recoverable',async()=>{
 const payload=parse(context.MPFieldMapExport.build(await workspacePromise)),t=harness(payload);const key=payload.workspace.records.find(r=>r.mpId==='513').key;
 assert.equal(t.api.select(key),true);const before=t.api.getMapModel();t.resize(400,500);const after=t.api.getMapModel();assert.equal(after.zoom,before.zoom);assert.deepEqual(after.center,before.center);assert.equal(t.api.getState().selected,key);
 t.api.zoom(1);assert.equal(t.api.getMapModel().zoom,Math.min(18,before.zoom+1));t.api.fit();assertFills(t.api.getMapModel());
});
test('online tiles stay opt-in and use integer tile coordinates at fractional fit zoom',async()=>{
 const t=harness(parse(context.MPFieldMapExport.build(await workspacePromise)));
 assert.doesNotMatch(t.get('fm-map').innerHTML,/<image href="https:/);t.get('fm-online').checked=true;t.get('fm-online').fire('change');const links=[...t.get('fm-map').innerHTML.matchAll(/<image href="(https:[^"]+)"/g)].map(m=>m[1]);assert.ok(links.length>0&&links.length<40);for(const link of links)assert.match(link,/\/xyz\/pale\/\d+\/\d+\/\d+\.png$/);
 t.get('fm-online').checked=false;t.get('fm-online').fire('change');assert.doesNotMatch(t.get('fm-map').innerHTML,/<image href="https:/);
});
test('snapshot tiles remain embedded and opt-in online setting does not alter them',async()=>{
 const workspace=await workspacePromise,view=context.MPFieldMapExport.fitView(workspace),tiles=context.MPFieldMapDownload.planTiles(view).map(tile=>({z:tile.z,x:tile.x,y:tile.y,dataUrl:pixel}));
 const payload=parse(context.MPFieldMapExport.build(workspace,{view,autoFit:true,backgroundTiles:tiles})),t=harness(payload);assertFills(t.api.getMapModel());assert.equal(t.api.getState().snapshots,true);assert.match(t.get('fm-map').innerHTML,/<image href="data:image\/png/);assert.doesNotMatch(t.get('fm-map').innerHTML,/<image href="https:/);
 t.resize(400,600);assert.match(t.get('fm-map').innerHTML,/<image href="data:image\/png/);assertFills(t.api.getMapModel());
});
test('download differentiates automatic whole-area fit from intentionally saved view',async()=>{
 const workspace=await workspacePromise,automatic=parse(await context.MPFieldMapDownload.create(workspace,{})),view={center:{lat:33.82,lon:130.71},zoom:16},explicit=parse(await context.MPFieldMapDownload.create(workspace,{view}));
 assert.equal(automatic.autoFit,true);assert.equal(explicit.autoFit,false);assertFills(harness(automatic).api.getMapModel());const model=harness(explicit).api.getMapModel();assert.equal(model.zoom,16);assert.ok(Math.abs(model.center.lon-view.center.lon)<1e-10);assert.ok(Math.abs(model.center.lat-view.center.lat)<1e-10);
});
test('export contains one map, labeled controls, print-safe detail and all original public photos',async()=>{
 const result=context.MPFieldMapExport.build(await workspacePromise);assert.equal(result.summary.records,213);assert.equal(result.summary.embeddedPhotos,427);assert.equal(result.summary.externalVideos,213);assert.equal((result.html.match(/id="fm-map"/g)||[]).length,1);for(const text of ['＋ 拡大','− 縮小','全地点を表示','地図を広く見る','背景地図・凡例・地図の移動','乗り場一覧から選ぶ'])assert.ok(result.html.includes(text));assert.match(result.html,/@media print/);
 for(const match of result.html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(!match[0].includes('type="application/json"'))new vm.Script(match[1]);
});

test('public map offers the current short, area guide and LINE link without automatic YouTube requests',async()=>{
 const result=await P.build(catalog,{builder:context.MPFieldMapExport,baseURL:'https://tiida0810.github.io/noriba-lab/',registry:C,loadPhoto:async photo=>'data:image/png;base64,'+Buffer.from(photo.url).toString('base64')});
 const payload=parse(result), {api,get}=harness(payload);
 assert.equal(payload.publicVideos.length,213);
 for(const row of payload.workspace.records){
   const [short,wide]=catalog.stops.find(s=>s.id===row.mpId).videos;
   assert.ok(api.select(row.key));
   const detail=get('fm-detail').innerHTML;
   assert.ok(detail.includes(short.url.split('/').pop()) && detail.includes(wide.url) && detail.includes(catalog.reservationGuide.url.split('/').pop()),row.mpId);
   assert.doesNotMatch(detail,/<iframe/i);
 }
});

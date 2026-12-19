'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const model = require('../facility-workspace.js').testing;
const guide = require('../landmark-guide.js');
const catalog = require('../public-data/udc2026.json');
const source = fs.readFileSync(__dirname+'/../facility-workspace.js','utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function harness(options={}) {
  const nodes=[],calls=[],settings={region:'nakama',failFetch:false,...options};
  let document;
  class Element {
    constructor(tag){this.tagName=tag;this.attrs={};this.children=[];this.handlers={};this.style={};this.hidden=false;this.disabled=false;this.open=false;this._text='';const names=new Set();this.classList={add(...values){values.forEach(value=>names.add(value));},remove(...values){values.forEach(value=>names.delete(value));},toggle(value,force){if(force===undefined? !names.has(value):force)names.add(value);else names.delete(value);},contains(value){return names.has(value);}};nodes.push(this);}
    setAttribute(name,value){this.attrs[name]=String(value);if(name==='id')this.id=String(value);}
    getAttribute(name){return this.attrs[name]??null;}
    append(...items){for(const item of items){this.children.push(item);if(item && typeof item==='object')item.parentElement=this;}}
    replaceChildren(...items){this.children=[];this._text='';this.append(...items);}
    addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
    async fire(name){for(const fn of this.handlers[name]||[])await fn({target:this});await settle();}
    focus(){document.activeElement=this;}
    scrollIntoView(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
    set textContent(value){this._text=String(value);this.children=[];}
    get textContent(){return this._text+this.children.map(item=>typeof item==='object'?item.textContent:String(item)).join('');}
  }
  const host=new Element('div');
  document={createElement:tag=>new Element(tag),getElementById:id=>nodes.find(node=>node.id===id)||null,addEventListener(){}};
  document.body=new Element('body');
  const realGuide={...guide,init:async()=>true,refresh:async()=>true,setMapSelection:value=>calls.push({kind:'selection',value:clone(value)}),showStop:(id)=>calls.push({kind:'photo',id})};
  const planner={getRegionSummary:()=>({key:settings.region}),setRegion:async key=>{calls.push({kind:'region',key});if(settings.refuseRegion)return false;settings.region=key;return true;},expansion:{getRegion:()=>settings.localRegion,action:async(action,value)=>{calls.push({kind:action,value:clone(value)});return {ok:true};}},fieldRegistry:{getState:()=>({records:settings.records||[]}),getStatus:()=>({revision:settings.registryRevision||0})},publicWaitingMap:{refresh(){calls.push({kind:'refresh'});}}};
  const window={document,MPFieldRegistry:require('../field/mp-field-registry.js'),LandmarkGuide:realGuide,addEventListener(){},setTimeout,clearTimeout,fetch:async()=>({ok:!settings.failFetch,status:settings.failFetch?503:200,headers:{get:()=>null},text:async()=>JSON.stringify(catalog)})};
  const context=vm.createContext({window,module:{exports:{}},TextEncoder,AbortController,console});vm.runInContext(source,context);
  const api=window.NoribaFacilities;await api.init(planner,{host});
  const find=(attribute,value)=>{const visit=node=>node.attrs[attribute]===value?node:node.children.filter(x=>x&&typeof x==='object').map(visit).find(Boolean);return visit(host);};
  return {api,host,settings,calls,nodes,get:id=>document.getElementById(id),find};
}

test('public catalog distinguishes 20 facilities, 19 known positions and 213 MP records without editing them',()=>{
  const before=JSON.stringify(catalog);
  assert.equal(catalog.facilities.length,20);assert.equal(catalog.facilities.filter(model.isPoint).length,19);
  assert.equal(catalog.stops.length,213);assert.equal(catalog.stops.reduce((n,stop)=>n+stop.photos.length,0),427);
  for(const value of [{lat:null,lon:null},{lat:'33.8',lon:130.7},{lat:91,lon:130},{lat:33,lon:Infinity},{}])assert.equal(model.isPoint(value),false);
  assert.equal(model.isPoint({lat:0,lon:0}),true);assert.equal(JSON.stringify(catalog),before);
});

test('search normalizes full-width MP numbers, Latin case and aliases while keeping all matching rows',()=>{
  assert.deepEqual(model.filterRows(catalog.stops,'４２９').map(row=>row.id),['429']);
  assert.equal(model.filterRows(catalog.facilities,'小学校').length,6);
  const rows=[{id:'a',name:'New place',aliases:['OLD NAME']},{id:'b',name:'OLD NAME'}];
  assert.deepEqual(model.filterRows(rows,'ｏｌｄ ｎａｍｅ').map(row=>row.id),['a','b']);
  assert.equal(model.filterRows(rows,'no such result').length,0);
});

test('fit bounds ignore missing or withdrawn positions and remain finite for a single usable point',()=>{
  assert.equal(model.focusBounds([{lat:null,lon:null},{lat:33,lon:130,excludeFromNearby:true}]),null);
  const bounds=model.focusBounds([{lat:33.8,lon:130.7},{lat:null,lon:null},{lat:-30,lon:-120,excludeFromNearby:true}]);
  assert(bounds.every(Number.isFinite));assert(bounds[0]<130.7&&bounds[2]>130.7);assert(bounds[1]<33.8&&bounds[3]>33.8);
  assert(bounds[2]-bounds[0]<0.01);assert.equal(catalog.facilities.filter(row=>model.facilitySymbol(row)==='文').length,10);
});

test('facility UI loads known counts without auto-selecting or moving the map',async()=>{
  const h=await harness();const state=h.api.getState();
  assert.equal(state.loaded,true);assert.equal(state.facilityCount,20);assert.equal(state.locatedFacilityCount,19);assert.equal(state.stopCount,213);assert.equal(state.photoCount,427);
  assert.equal(h.host.hidden,true);assert.equal(state.selectedFacilityId,'');assert.equal(h.calls.some(call=>call.kind==='fitBounds'),false);
  h.api.setActive(true);assert.equal(h.host.hidden,false);assert(h.find('data-nf-facility','nakama_city_hall'));
});

test('a facility with unknown coordinates retains its named MP photos without invented distance or map focus',async()=>{
  const h=await harness();h.api.setActive(true);
  await h.find('data-nf-facility','reganet_nakama').fire('click');
  assert.equal(h.api.getState().selectedFacilityId,'reganet_nakama');
  assert.match(h.get('nf-selection').textContent,/位置確認待ち/);assert.match(h.get('nf-selection').textContent,/未算出/);
  assert(h.find('data-nf-photo','521'));assert.equal(h.calls.some(call=>call.kind==='fitBounds'),false);
});

test('city hall now focuses its representative point without claiming an entrance',async()=>{
  const h=await harness();h.api.setActive(true);
  await h.find('data-nf-facility','nakama_city_hall').fire('click');
  const text=h.get('nf-selection').textContent;
  assert.match(text,/45 m/);assert.match(text,/入口・校門の位置は未確認/);
  assert(h.find('data-nf-photo','518'));assert(h.calls.some(call=>call.kind==='fitBounds'));
});

test('known school selection moves the map and opens only its corresponding MP photo',async()=>{
  const h=await harness();h.api.setActive(true);
  await h.find('data-nf-facility','nakama_elementary').fire('click');
  assert.equal(h.api.getState().selectedFacilityId,'nakama_elementary');assert(h.calls.some(call=>call.kind==='fitBounds'));
  assert.match(h.get('nf-selection').textContent,/MP 238/);await h.find('data-nf-photo','238').fire('click');
  assert.deepEqual(h.calls.filter(call=>call.kind==='photo'),[{kind:'photo',id:'238'}]);
  await h.get('nf-clear').fire('click');assert.equal(h.api.getState().selectedFacilityId,'');assert.equal(h.get('nf-clear').hidden,true);
});

test('MP search and selection keep 429 position cautions out of the following 428 record',async()=>{
  const h=await harness();h.api.setActive(true);await h.find('data-nf-mode','stops').fire('click');
  h.get('nf-search').value='４２９';await h.get('nf-search').fire('input');await h.find('data-nf-stop','429').fire('click');
  assert.equal(h.api.getState().selectedStopId,'429');const caution='位置相違';assert(!h.get('nf-selection').textContent.includes(caution));assert(h.get('nf-selection').textContent.includes('動画を見る'));
  h.get('nf-search').value='428';await h.get('nf-search').fire('input');await h.find('data-nf-stop','428').fire('click');
  assert.equal(h.api.getState().selectedStopId,'428');assert.equal(h.get('nf-selection').textContent.includes(caution),false);
});

test('a refused municipality change does not focus the map into a different current region',async()=>{
  const h=await harness({region:'umi',refuseRegion:true});h.api.setActive(true);
  await h.find('data-nf-facility','nakama_elementary').fire('click');
  assert.equal(h.settings.region,'umi');assert.equal(h.calls.some(call=>call.kind==='fitBounds'),false);assert.match(h.get('nf-status').textContent,/切り替えられません/);
});

test('catalog load failure exposes retry and successful retry recovers the complete catalog',async()=>{
  const h=await harness({failFetch:true});assert.equal(h.api.getState().loaded,false);assert.equal(h.get('nf-retry').hidden,false);assert.equal(h.get('nf-search').disabled,true);
  h.settings.failFetch=false;await h.get('nf-retry').fire('click');assert.equal(h.api.getState().loaded,true);assert.equal(h.api.getState().photoCount,427);assert.equal(h.get('nf-retry').hidden,true);
});

test('local photo matching never borrows another municipality or an unidentified service with the same MP number',()=>{
  const region={key:'local_test',label:'試験市',datasetSignature:'dataset-a',facilities:[],stops:[{id:'238',name:'市役所前',lat:35,lon:139}]};
  const records=[
    {municipality:'中間市',service:'のるーとなかま',mpId:'238',name:'中間小学校',photo:{url:'https://example.test/nakama.jpg'}},
    {municipality:'試験市',service:'市内線',mpId:'238',name:'市役所前',lat:35,lon:139,photo:{url:'https://example.test/local.jpg'}},
    {municipality:'試験市',service:'市内線',mpId:'238',name:'旧案',planLink:{municipalityKey:'other_project',sourceMPId:'238'},photo:{url:'https://example.test/other.jpg'}}
  ];
  const result=model.localCatalog(region,records);
  assert.equal(result.stops.length,2);assert.equal(result.stops[0].photos.length,0);
  assert.equal(result.stops[1].displayId,'238');assert.equal(result.stops[1].service,'市内線');assert.deepEqual(result.stops[1].photos,[records[1].photo]);
  assert.equal(result.stops.some(s=>s.photos.some(p=>/nakama|other/.test(p.url))),false);
});

test('explicit service and region-bound plan links resolve photos without mutating the source data',()=>{
  const region={key:'local_test',label:'試験市',datasetSignature:'dataset-a',facilities:[{id:'school',name:'試験小学校',category:'小学校',lat:35,lon:139}],stops:[{id:'A',service:'市内線',name:'学校前',lat:35,lon:139},{id:'B',name:'新候補',lat:35.001,lon:139}]};
  const records=[{municipality:'試験市',service:'市内線',mpId:'A',photo:{url:'https://example.test/a.jpg'}},{municipality:'試験市',service:'検討案',mpId:'custom-B',photo:{url:'https://example.test/b.jpg'},planLink:{municipalityKey:'local_test',datasetSignature:'dataset-a',sourceMPId:'B'}}];
  const before=JSON.stringify({region,records}),result=model.localCatalog(region,records);
  assert.equal(result.stops.length,2);assert.deepEqual(result.stops.map(s=>s.photos[0].url),['https://example.test/a.jpg','https://example.test/b.jpg']);assert.equal(JSON.stringify({region,records}),before);
});

test('archived and computed prototype records never become local guide stops or photo matches',()=>{
  const region={key:'local_test',label:'試験市',service:'市内線',stops:[{id:'A',name:'学校前',lat:35,lon:139}]};
  const base={municipality:'試験市',service:'市内線',mpId:'A',name:'写真のある記録',photo:{url:'https://example.test/hidden.jpg'}};
  const result=model.localCatalog(region,[{...base,active:false},{...base,archived:true},{...base,prototype:true},{...base,planLink:{municipalityKey:'local_test',sourceMPId:'A',prototype:true}}]);
  assert.equal(result.stops.length,1);assert.equal(result.stops[0].photos.length,0);assert.equal(result.separateLedgerCount,0);
});

test('local facility selection focuses the selected region and cannot switch back to Nakama',async()=>{
  const h=await harness({region:'local_test',localRegion:{key:'local_test',label:'試験市',facilities:[{id:'school',name:'試験小学校',category:'小学校',lat:35,lon:139}],stops:[{id:'238',name:'学校前',lat:35.001,lon:139}]}});
  h.api.setActive(true,{regionKey:'local_test'});
  assert.equal(h.api.getState().regionKey,'local_test');assert.equal(h.api.getState().photoCount,0);
  await h.find('data-nf-facility','school').fire('click');
  assert(h.calls.some(c=>c.kind==='fitBounds'));assert.equal(h.calls.some(c=>c.kind==='region'||c.kind==='photo'),false);
  assert.match(h.get('nf-selection').textContent,/対応する登録写真はありません/);
  assert.equal(h.get('nf-selection').textContent.includes('中間小学校'),false);
});

test('an imported region without facilities opens stop search and explains an empty catalog',async()=>{
  const h=await harness({region:'local_empty',localRegion:{key:'local_empty',label:'空の試験地域',facilities:[],stops:[]}});
  h.api.setActive(true,{regionKey:'local_empty'});
  assert.equal(h.api.getState().mode,'stops');assert.equal(h.api.getState().stopCount,0);assert.match(h.get('nf-search').placeholder,/MP番号/);
  assert.match(h.host.textContent,/配置案の作成/);assert.equal(h.calls.some(c=>c.kind==='region'),false);
});

test('local photo dialog shows only its service-matched ledger photo and closes when leaving the task',async()=>{
  const h=await harness({region:'local_test',localRegion:{key:'local_test',label:'試験市',facilities:[],stops:[{id:'238',name:'学校前',service:'市内線',lat:35,lon:139}]},records:[{municipality:'試験市',service:'市内線',mpId:'238',name:'学校前',photo:{url:'https://example.test/correct.jpg'}},{municipality:'中間市',service:'のるーとなかま',mpId:'238',name:'中間小学校',photo:{url:'https://example.test/wrong.jpg'}}]});
  h.api.setActive(true,{regionKey:'local_test'});await h.find('data-nf-stop','238').fire('click');await h.find('data-nf-photo','238').fire('click');
  const dialog=h.nodes.find(n=>n.tagName==='dialog');assert(dialog.open);assert.match(dialog.textContent,/試験市.*市内線/);assert.equal(dialog.children.filter(n=>n.tagName==='figure').length,1);
  assert.equal(dialog.children.find(n=>n.tagName==='figure').children[0].attrs.src,'https://example.test/correct.jpg');assert.equal(h.calls.some(c=>c.kind==='photo'),false);
  h.api.setActive(false);assert.equal(dialog.open,false);
});

test('guide and comparison facilities merge by evidence IDs while held coordinates and source files remain unchanged',()=>{
  const publicData={facilities:[{id:'guide-a',name:'A',lat:33,lon:130}],stops:[]};
  const region={key:'nakama',facilities:[{id:'lm-a',name:'A comparison',lat:34,lon:131},{id:'lm-b',name:'B',lat:35,lon:132,evaluationHold:true}]};
  const before=JSON.stringify([publicData,region]);
  const merged=model.mergeNakamaCatalog(publicData,region,f=>['guide-a','lm-a'].includes(f.id)?{facilityId:'guide-a',matchedCatalogIds:['guide-a','lm-a']}:null);
  assert.equal(merged.facilities.length,2);
  assert.equal(merged.facilities[0].lat,33);
  assert(merged.facilities[0].facilityAliases.includes('lm-a'));
  assert.equal(merged.facilities[1].lat,null);
  assert.equal(merged.facilities[1].lon,null);
  assert.equal(JSON.stringify([publicData,region]),before);
  assert.equal(model.mergeNakamaCatalog(publicData,{...region,key:'other'},()=>null).facilities.length,1);
});
test('saved guidance resolves the exact stop ID and never borrows another service with the same display number',()=>{
  const stops=[{id:'service-a:12',displayId:'12'},{id:'service-b:12',displayId:'12'}];
  assert.equal(model.savedGuidanceStop({stopId:'service-b:12',mpId:'12'},stops),stops[1]);
  assert.equal(model.savedGuidanceStop({stopId:'removed:12',mpId:'12'},stops),null);
});

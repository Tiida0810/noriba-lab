'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const core=require('../field/mp-field-registry.js');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function harness(){
  const mark=html.indexOf('let workspace,adapter={},mounted=false'),start=html.lastIndexOf('(function(global){',mark),suffix="})(typeof window!=='undefined'?window:globalThis);",end=html.indexOf(suffix,mark)+suffix.length;
  const nodes=new Map(['fr-filter','fr-detail','fr-search'].map(id=>[id,{innerHTML:'',value:'',setAttribute(){}}]));
  const sandbox={MPFieldRegistry:core,document:{getElementById:id=>nodes.get(id)||null},ReadableData:{render:()=>''}};
  vm.createContext(sandbox);
  // Mount only the production rendering functions; the full editor's event
  // wiring is outside this focused test of region filtering and empty states.
  const source=html.slice(start,end).replace('global.MPFieldRegistryUI=api;','global.MPFieldRegistryUI=api;global.mountFilterTest=()=>{mounted=true;};');
  vm.runInContext(source,sandbox);sandbox.mountFilterTest();return {api:sandbox.MPFieldRegistryUI,nodes};
}
function row(municipality,mpId){return {municipality,service:'路線',mpId,name:'停留所'+mpId,lat:33.8,lon:130.7,confirmation:'unconfirmed'};}
test('an explicitly selected municipality with zero records stays empty after rendering and workspace replacement',()=>{
  const h=harness();h.api.upsert(row('中間市','513'));const before=h.api.exportJSON();
  assert.equal(h.api.setMunicipalityFilter('追加した市').count,0);
  assert.equal(h.api.getStatus().municipalityFilter,'追加した市');assert.equal(h.api.getMapModel().points.length,0);
  assert.match(h.nodes.get('fr-filter').innerHTML,/追加した市（未登録）/);assert.equal(h.nodes.get('fr-filter').value,'追加した市');assert.equal(h.api.exportJSON(),before);
  h.api.loadWorkspace(h.api.getState());h.api.refresh();
  assert.equal(h.api.getStatus().municipalityFilter,'追加した市');assert.equal(h.api.getMapModel().points.length,0);
  assert.equal(h.api.setMunicipalityFilter('中間市').count,1);assert.equal(h.api.getMapModel().points.length,1);
  assert.equal(h.api.setMunicipalityFilter('').count,1);assert.equal(h.api.getStatus().municipalityFilter,'');
});
test('changing municipality clears a selected foreign photo/editor and does not mutate registry records',()=>{
  const h=harness();h.api.upsert(row('中間市','513'));const before=h.api.exportJSON();
  h.api.select(h.api.getState().records[0].key);assert(h.api.getStatus().selectedKey);
  h.api.setMunicipalityFilter('追加した市');
  assert.equal(h.api.getStatus().selectedKey,'');assert.equal(h.api.getStatus().editingKey,null);
  assert.doesNotMatch(h.nodes.get('fr-detail').innerHTML,/中間市|513/);assert.equal(h.api.exportJSON(),before);
});
test('unregistered municipality option is escaped and becomes an ordinary choice when its first row is added',()=>{
  const h=harness(),name='新しい<市>';h.api.setMunicipalityFilter(name);
  assert.match(h.nodes.get('fr-filter').innerHTML,/新しい&lt;市&gt;（未登録）/);assert.doesNotMatch(h.nodes.get('fr-filter').innerHTML,/<市>/);
  h.api.upsert(row(name,'1'));h.api.refresh();assert.doesNotMatch(h.nodes.get('fr-filter').innerHTML,/未登録/);
  assert.equal(h.api.getMapModel().points.length,1);assert.equal(h.api.getStatus().municipalityFilter,name);
});

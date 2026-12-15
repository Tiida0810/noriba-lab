const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/../index.html', 'utf8');
function part(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'Expected application function boundaries');
  return source.slice(a, b);
}
function deferred() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; }
const clone = value => JSON.parse(JSON.stringify(value));
function initializationHarness(loader = async () => ({})) {
  const messages=[], loaded=[], loading=[], selection=[];
  const nodes = {
    'municipality-select': { value:'umi' },
    'loading-panel': {}, 'loading-title': {}, 'loading-message': {},
    'planner-main': { setAttribute(){}, removeAttribute(){} }
  };
  const baseline = ['A','B','C'].map(id => ({ id, label:'実MPの案', activeStopIds:[], customStops:Array.from({length:213}, (_,i) => ({ id:'field:'+i, lat:33.8, lon:130.7, z:null })) }));
  const ctx = {
    window: { LandmarkGuide: { loadComparisonData: loader, initialComparisonScenarios: () => clone(baseline) } },
    state: { municipalityKey:'umi', views:{}, selected:0, scenarios:[{id:'A',label:'旧仮配置',activeStopIds:['NZ001'],customStops:[]}], params:{}, revision:0 },
    municipalities:[{key:'umi',label:'宇美町'}, {key:'nakama',label:'中間市',countPlanningProfile:{kind:'nakama_fresh213'}}],
    regionLoadGeneration:0, regionPicker:{ setBusy:(b,k)=>loading.push([b,k]), setSelected:k=>selection.push(k) },
    regionStore:{ load:async k=>loaded.push(k), releaseExcept(){} },
    $:id=>nodes[id], municipalityDisplayLabel:m=>m.label, clone, labels:['A','B','C'], letters:['A','B','C'],
    stops:m=>m.stops||[], guardLearningInputs:()=>false,
    toast:m=>messages.push(m), refreshLearning(){}, setRegion:k=>{ctx.state.municipalityKey=k; nodes['municipality-select'].value=k;},
    region:()=>ctx.municipalities.find(m=>m.key===ctx.state.municipalityKey),
    learningViolation:()=>null, expansionLocked:()=>false,
    changed:()=>{ctx.state.revision++;}, renderEditor(){}
  };
  vm.createContext(ctx);
  vm.runInContext(part('  let nakamaInitialScenarios=null;', '  function updatePopulationPoints()') +
    part('  function regionLoading(busy,key)', '  function bindJapanRegionPicker()'), ctx);
  return {ctx, nodes, messages, loaded, loading, selection, baseline};
}

test('new Nakama data failure is visible and restores the region selector without replacing work', async () => {
  const h=initializationHarness(async()=>{throw Error('HTTP 503: 実MP読込失敗');});
  h.nodes['municipality-select'].value='nakama';
  const before=JSON.stringify(h.ctx.state);
  await assert.rejects(h.ctx.chooseRegion('nakama'), /503/);
  assert.equal(JSON.stringify(h.ctx.state),before);
  assert.equal(h.nodes['municipality-select'].value,'umi');
  assert.match(h.messages.at(-1),/503/);
  assert.equal(h.nodes['loading-panel'].hidden,true);
  assert.deepEqual(h.loaded,[]);
});

test('the last region selection wins while Nakama public data is delayed', async () => {
  const pending=deferred(), h=initializationHarness(()=>pending.promise);
  const first=h.ctx.chooseRegion('nakama');
  await h.ctx.chooseRegion('umi');
  pending.resolve({});
  assert.equal(await first,false);
  assert.equal(h.ctx.state.municipalityKey,'umi');
  assert.deepEqual(h.loaded,['umi']);
});

test('a late failed selection cannot replace the current selection or its message', async () => {
  const pending=deferred(), h=initializationHarness(()=>pending.promise);
  const first=h.ctx.chooseRegion('nakama');
  await h.ctx.chooseRegion('umi');
  pending.reject(Error('古い要求の失敗'));
  await assert.rejects(first,/古い要求/);
  assert.equal(h.ctx.state.municipalityKey,'umi');
  assert.equal(h.messages.length,0);
  assert.equal(h.nodes['loading-panel'].hidden,true);
});

test('restored virtual Nakama stays intact until an explicit successful reset obtains all real MPs', async () => {
  let requests=0;
  const h=initializationHarness(async()=>{requests++;return {};});
  h.ctx.state.municipalityKey='nakama';
  const before=JSON.stringify(h.ctx.state.scenarios);
  assert.equal(requests,0);
  assert.equal(await h.ctx.resetCurrentScenario(),true);
  assert.equal(requests,1);
  assert.notEqual(JSON.stringify(h.ctx.state.scenarios),before);
  assert.equal(h.ctx.state.scenarios[0].activeStopIds.length,0);
  assert.equal(h.ctx.state.scenarios[0].customStops.length,213);
  assert.match(h.messages.at(-1),/登録済み実MP213地点/);
});

test('failed reset or changed work while waiting leaves the existing scenario untouched', async () => {
  const failed=initializationHarness(async()=>{throw Error('ネットワーク失敗');});
  failed.ctx.state.municipalityKey='nakama';
  const before=JSON.stringify(failed.ctx.state.scenarios);
  assert.equal(await failed.ctx.resetCurrentScenario(),false);
  assert.equal(JSON.stringify(failed.ctx.state.scenarios),before);
  assert.match(failed.messages.at(-1),/ネットワーク失敗/);
  const pending=deferred(), h=initializationHarness(()=>pending.promise);
  h.ctx.state.municipalityKey='nakama';
  const reset=h.ctx.resetCurrentScenario();
  h.ctx.state.scenarios[0].label='読込中の編集を保持';
  pending.resolve({});
  assert.equal(await reset,false);
  assert.equal(h.ctx.state.scenarios[0].label,'読込中の編集を保持');
  assert.deepEqual(h.ctx.state.scenarios[0].activeStopIds,['NZ001']);
});

function pointHarness(child=false) {
  const detail={innerHTML:''};
  const escape = value=>String(value).replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  const ctx={ $:id=>id==='point-detail'?detail:null, esc:escape, lat:p=>p.lat, lon:p=>p.lon, stopId:p=>p.id,
    state:{}, lastPointHit:null, isChildView:()=>child, requestDraw(){}, region:()=>({countPlanningProfile:{kind:'nakama_fresh213'}}) };
  vm.createContext(ctx);
  vm.runInContext(part('  function isFieldRegistryPoint(p)', '  function setMode(mode)') +
    part('  function childPointSummary(hit)', '  function learningStable(v)') +
    part('  const countOriginalPointDetail=showPointDetail;', '  const countOriginalInit=init;'),ctx);
  return {ctx,detail};
}
const field={id:'field:nakama:513',name:'MP 513 イオン',lat:33.8,lon:130.7,source:'field_registry_coordinate',fieldRegistryLink:{mpId:'513',coordinateBasis:'自主調査 <確認>'}};

test('real registry MP details never call the point a simulated or manually added location', () => {
  for (const child of [false,true]) for (const kind of ['custom','stop']) {
    const h=pointHarness(child); h.ctx.showPointDetail({kind,point:field});
    assert.match(h.detail.innerHTML,/登録した実MPの位置/);
    assert.match(h.detail.innerHTML,/MP番号 513/);
    assert.doesNotMatch(h.detail.innerHTML,/机上仮配置|追加候補・設置未確認|自分で置いた、仮/);
    assert.match(h.detail.innerHTML,/自主調査 &lt;確認&gt;/);
    if(child)assert.match(h.detail.innerHTML,/現地の記録にある乗り場/);
  }
});

test('ordinary added candidates and old virtual baseline points retain their distinct descriptions', () => {
  const h=pointHarness(true);
  h.ctx.showPointDetail({kind:'custom',point:{id:'C1',name:'候補',lat:33.8,lon:130.7,source:'user_moved_coordinate'}});
  assert.match(h.detail.innerHTML,/追加候補・設置未確認/);
  assert.match(h.detail.innerHTML,/自分で置いた、仮/);
  assert.doesNotMatch(h.detail.innerHTML,/登録した実MP/);
  h.ctx.showPointDetail({kind:'stop',point:{id:'NZ001',name:'初期点',lat:33.8,lon:130.7}});
  assert.match(h.detail.innerHTML,/初期213地点の机上仮配置/);
  assert.doesNotMatch(h.detail.innerHTML,/登録した実MP/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const guide = require('../landmark-guide.js');
const source = JSON.parse(fs.readFileSync(__dirname + '/../public-data/udc2026.json', 'utf8'));
function uiHarness(bundles, plannerOverrides = {}) {
  const vm = require('node:vm'), nodes = [];
  class Element {
    constructor(tag) { this.tagName=tag; this.children=[]; this.attrs={}; this.events={}; this.style={}; this.value=''; this.open=false; this.isConnected=true; const classes=new Set();this.classList={toggle(name,force){if(force===undefined?!classes.has(name):force)classes.add(name);else classes.delete(name);},contains(name){return classes.has(name);}}; nodes.push(this); }
    setAttribute(k,v){this.attrs[k]=String(v);if(k==='id')this.id=String(v);if(k==='open')this.open=true;}
    removeAttribute(k){delete this.attrs[k];if(k==='open')this.open=false;}
    append(...children){for(const child of children){this.children.push(child);child.parentElement=this;}}
    appendChild(child){this.append(child);return child;}
    replaceChildren(...children){this.children=[];this._text='';this.append(...children);}
    set textContent(value){this._text=String(value);this.children=[];}
    get textContent(){return (this._text||'')+this.children.map(n=>n.textContent).join('');}
    addEventListener(name,fn){(this.events[name]??=[]).push(fn);}
    click(){for(const f of this.events.click||[])f({preventDefault(){}});}
    focus(){} scrollIntoView(){} close(){this.open=false;} showModal(){this.open=true;}
    remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.isConnected=false;}
    insertAdjacentElement(position,node){if(position==='beforebegin'&&this.parentElement)this.parentElement.append(node);else this.append(node);}
  }
  const body=new Element('body'), home=new Element('section');home.setAttribute('id','landmark-guide');body.append(home);
  const document={body,createElement:tag=>new Element(tag),createTextNode:value=>{const n=new Element('#text');n.textContent=value;return n;},getElementById:id=>nodes.find(n=>n.id===id&&n.isConnected)||null,querySelectorAll:()=>[],addEventListener(){}};
  let focusCount=0, regionCalls=0, index=0;
  const planner={getRegionSummary:()=>({key:'umi',label:'宇美町',stops:[],scenarios:[]}),workspace:{navigate:()=>({ok:true})},setRegion:async()=>{regionCalls++;return false;},publicWaitingMap:{refresh(){},focusReference(){focusCount++;return true;}},...plannerOverrides};
  const window={document,location:{href:'https://example.test/noriba-lab/',protocol:'https:'},setTimeout,clearTimeout,addEventListener(){},fetch:async()=>{const value=bundles[Math.min(index++,bundles.length-1)];if(value instanceof Error)throw value;return {ok:true,headers:{get:()=>null},text:async()=>JSON.stringify(value)};}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/../landmark-guide.js','utf8'),{window,URL,AbortController,TextEncoder,setTimeout,clearTimeout});
  const descendants=node=>[node,...node.children.flatMap(descendants)];
  return {guide:window.LandmarkGuide,planner,home,body,nodes,descendants,counts:()=>({focusCount,regionCalls})};
}
test('comparison UI requires saving dirty work, starts only by action, and restores the session backup',async()=>{
  const before={format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:'nakama',scenarios:['A','B','C'].map(id=>({id,label:'仮配置',activeStopIds:['NZ001'],customStops:[]})),parameters:{uphillWeight:10},recordKinds:[],viewPreferences:{},selectedScenario:0};
  let current=structuredClone(before),applied=0,saved=0,pending=false;
  const h=uiHarness([source],{getRegionSummary:()=>({key:'nakama',stops:[],scenarios:current.scenarios}),getState:()=>structuredClone(current),getEditState:()=>({dirty:true}),expansion:{downloadFile(){saved++;}},publicMpComparison:{assertReady(){if(pending)throw Error('未反映の入力');},apply(next,expected){assert.deepEqual(JSON.parse(JSON.stringify(expected)),current);applied++;current=JSON.parse(JSON.stringify(next));}}});
  await h.guide.init(h.planner);assert.equal(applied,0);
  const click=async label=>{const b=h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent===label);assert(b,label);b.click();await new Promise(resolve=>setImmediate(resolve));};
  await click('取得済み213地点の位置で比較を開始');assert.equal(applied,0);assert(h.home.textContent.includes('未保存の変更'));
  await click('開始前の作業JSONを保存');assert.equal(saved,1);
  current.parameters.uphillWeight=5;
  await click('取得済み213地点の位置で比較を開始');assert.equal(applied,0);
  await click('開始前の作業JSONを保存');
  pending=true;await click('取得済み213地点の位置で比較を開始');assert.equal(applied,0);pending=false;
  const expectedBackup=structuredClone(current);
  await click('取得済み213地点の位置で比較を開始');assert.equal(applied,1);assert.equal(current.scenarios[0].customStops.length,213);assert.deepEqual(current.scenarios[0].activeStopIds,[]);
  await click('取得済み213地点の位置で比較を開始');assert.equal(applied,1);
  await click('開始前の作業へ戻す');assert.equal(applied,1);
  await click('現在の比較作業JSONを保存');await click('開始前の作業へ戻す');assert.equal(applied,2);assert.deepEqual(current,expectedBackup);
});
test('a replacement error after mutation keeps a usable session recovery snapshot',async()=>{
  const before={format:'mp-planning-scenarios',schemaVersion:13,municipalityKey:'nakama',scenarios:['A','B','C'].map(id=>({id,label:'仮配置',activeStopIds:['NZ001'],customStops:[]})),parameters:{uphillWeight:10},recordKinds:[],viewPreferences:{},selectedScenario:0};
  let current=structuredClone(before),fail=true;
  const h=uiHarness([source],{getRegionSummary:()=>({key:'nakama',stops:[],scenarios:current.scenarios}),getState:()=>structuredClone(current),getEditState:()=>({dirty:false}),publicMpComparison:{assertReady(){},apply(next){current=JSON.parse(JSON.stringify(next));if(fail){fail=false;throw Error('画面更新失敗');}}}});
  await h.guide.init(h.planner);
  const button=label=>h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent===label);
  button('取得済み213地点の位置で比較を開始').click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(current.scenarios[0].customStops.length,213);assert.equal(button('開始前の作業へ戻す').hidden,false);assert(h.home.textContent.includes('開始前の作業を保管'));
  button('開始前の作業へ戻す').click();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(current,before);
});
test('published data: 213 unique real MPs; candidate references remain distinct', () => {
  const data = guide.validate(source);
  assert.equal(data.stops.length, 213); assert.equal(new Set(data.stops.map(s => s.id)).size, 213);
  assert.equal(data.facilities.length, 20); assert.equal(data.stops.filter(s => s.photos.length).length, 213); assert.equal(data.stops.reduce((count,s) => count+s.photos.length,0),427); assert.equal(data.stops.filter(s => s.videos.length).length, 213);
});
test('missing or string coordinates never become zero coordinates', () => {
  assert.equal(guide.point({lat:null,lon:null}), false); assert.equal(guide.point({lat:'33',lon:'130'}), false);
  assert.equal(guide.distance({lat:null,lon:null},{lat:33,lon:130}), null); assert.deepEqual(guide.nearby({lat:null,lon:null}, source.stops), []);
});
test('distance sanity and order', () => {
  const origin={lat:0,lon:0}; assert.equal(guide.distance(origin,origin),0); assert(Math.abs(guide.distance(origin,{lat:0,lon:1})-111195.08)<1);
  const results=guide.nearby(origin,[{id:'far',lat:0,lon:1},{id:'near',lat:0,lon:.01}]); assert.equal(results[0].id,'near');
});
test('unverified moved locations are excluded from nearby rankings, but retained in named candidates', () => {
  const f={lat:33,lon:130,candidateMpIds:['a','missing']}, stops=[{id:'a',lat:33,lon:130,excludeFromNearby:true},{id:'b',lat:33.1,lon:130}];
  assert.deepEqual(guide.nearby(f,stops).map(x=>x.id),['b']); const candidates=guide.candidates(f,stops); assert.equal(candidates[0].distanceM,null); assert.equal(candidates[1].id,'missing'); assert.equal(candidates[1].stop,undefined);
});
test('duplicate IDs and invalid coordinates reject the entire bundle', () => {
  assert.throws(()=>guide.validate({...source,stops:[source.stops[0],source.stops[0]]}));
  assert.throws(()=>guide.validate({...source,stops:[{...source.stops[0],lat:91}]}));
});
test('media links are restricted to reviewed local images and valid YouTube routes', () => {
  for(const url of ['javascript:alert(1)','https://example.com/x.jpg','public-data/../outside.jpg','public-data/x.svg','data:image/png;base64,AAAA']) assert.equal(guide.safeURL(url,'photo'),'');
  assert(guide.safeURL('public-data/photos/213.jpg','photo'));
  assert(guide.safeURL('public-data/photos/213-02.jpg','photo','213'));
  assert(guide.safeURL('public-data/photos/518.jpeg','photo','518'));
  for(const url of ['public-data/photos/625.jpg','public-data/photos/625-02.jpg','public-data/photos/213-01.jpg','public-data/photos/213-02.jpg?source=x','public-data/photos/213-02.jpg#fragment','public-data/outside/213.jpg']) assert.equal(guide.safeURL(url,'photo','213'),'');
  assert(guide.safeURL('https://www.youtube.com/watch?v=abcdefghijk','video'));
  assert(guide.safeURL('https://youtu.be/abcdefghijk','video'));
  for(const url of ['https://youtube.com.evil.test/watch?v=abcdefghijk','https://www.youtube.com/redirect?q=bad','https://user:pass@www.youtube.com/watch?v=abcdefghijk']) assert.equal(guide.safeURL(url,'video'),'');
});

test('multiple photographs remain bound to their own MP in the published guide', () => {
  const fixture={schemaVersion:1,stops:[{id:'213',name:'駅の乗り場',photos:[{url:'public-data/photos/213.jpg'},{url:'public-data/photos/213-02.jpg'},{url:'public-data/photos/214.jpg'},{url:'public-data/photos/214-02.jpg'}],videos:[]}],facilities:[]};
  const validated=guide.validate(fixture);
  assert.deepEqual(validated.stops[0].photos.map(p=>p.url),['public-data/photos/213.jpg','public-data/photos/213-02.jpg']);
  assert.equal(fixture.stops[0].photos.length,4);
});

test('the fifteen newly received MPs include corrected coordinates and all 31 photographs', () => {
  const data=guide.validate(source), ids=['208','209','210','220','221','222','223','224','225','226','227','228','238','239','240'];
  assert.equal(new Set(data.stops.map(s=>s.id)).size,213);
  let photos=0;
  for(const id of ids){
    const stop=data.stops.find(s=>s.id===id);assert(stop,id);assert(guide.point(stop),id);assert.notEqual(stop.excludeFromNearby,true,id);
    assert.equal(stop.photos.length,id==='220'?3:2,id);photos+=stop.photos.length;
    for(const photo of stop.photos){assert(guide.safeURL(photo.url,'photo',id),photo.url);assert(fs.existsSync(__dirname+'/../'+photo.url),photo.url);}
  }
  assert.equal(photos,31);
  for(const [id,lat,lon] of [['225',33.833071,130.702793],['238',33.825455,130.70504],['240',33.833719,130.699452]]){
    const stop=data.stops.find(s=>s.id===id);assert.equal(stop.lat,lat,id);assert.equal(stop.lon,lon,id);
  }
});

test('all 29 newly received IDs retain finite source positions and their own 58 photographs and both verified video links', () => {
  const data=guide.validate(source), ids=Array.from({length:29},(_,i)=>String(401+i));
  const rows=ids.map(id=>data.stops.find(stop=>stop.id===id));
  assert.equal(data.stops.length,213);assert.equal(new Set(data.stops.map(stop=>stop.id)).size,213);
  assert.equal(rows.reduce((n,row)=>n+row.photos.length,0),58);
  for(const [index,stop] of rows.entries()){
    assert(stop,ids[index]);assert(guide.point(stop),stop.id);assert.notEqual(stop.excludeFromNearby,true,stop.id);
    assert.equal(stop.photos.length,2,stop.id);assert.equal(stop.videos.length,2,stop.id);
    assert.equal(stop.photoDate,'',stop.id);
    for(const photo of stop.photos){assert(guide.safeURL(photo.url,'photo',stop.id),photo.url);assert(fs.existsSync(__dirname+'/../'+photo.url),photo.url);assert.equal(photo.photographedAt,'',photo.url);}
  }
  const last=rows.at(-1),previous=rows.at(-2);
  assert.equal(last.id,'429');assert.equal(last.positionReviewRequired,undefined);assert.equal(last.positionNote,undefined);
  assert.notEqual(last.locationReviewRequired,true);assert.notEqual(previous.positionReviewRequired,true);
  assert.equal(previous.positionNote,undefined);
});

test('Synthetic MP429-specific position note stays on its own candidate and detail, not MP428',async()=>{
  const actual={...source.stops.find(stop=>stop.id==='429'),positionNote:'テスト用の位置注記',note:'テスト用の位置注記'}, previous=source.stops.find(stop=>stop.id==='428');
  assert(actual?.positionNote);const fixture={...source,stops:[actual,previous],facilities:[{id:'review429',name:'位置注意の検証施設',lat:actual.lat,lon:actual.lon,candidateMpIds:['429','428']}]};
  const h=uiHarness([fixture]);await h.guide.init(h.planner);
  const cards=h.nodes.filter(node=>node.attrs.class==='lg-stop-card');
  const candidate429=cards.find(node=>node.textContent.includes('MP 429'));
  const candidate428=cards.find(node=>node.textContent.includes('MP 428'));
  assert(candidate429);assert(candidate428);assert(candidate429.textContent.includes(actual.positionNote));assert(!candidate428.textContent.includes(actual.positionNote));
  const open=card=>h.descendants(card).find(node=>node.tagName==='button'&&node.textContent==='写真・動画と確認状況').click();
  open(candidate429);assert(h.nodes.some(node=>node.tagName==='dialog'&&node.open&&node.textContent.includes(actual.positionNote)));
  open(candidate428);assert(!h.nodes.some(node=>node.tagName==='dialog'&&node.open&&node.textContent.includes(actual.positionNote)));
});

test('Nakama elementary school now resolves candidate 238 and displays its registered photos and distance', async()=>{
  const h=uiHarness([source]);assert.equal(await h.guide.init(h.planner),true);
  const select=h.nodes.find(n=>n.tagName==='button'&&n.textContent==='中間小学校');assert(select);select.click();
  const facility=source.facilities.find(f=>f.name==='中間小学校'),candidate=guide.candidates(facility,source.stops).find(x=>x.id==='238');
  assert(candidate.stop);assert.equal(Math.round(candidate.distanceM),51);assert.equal(guide.nearby(facility,source.stops)[0].id,'238');
  assert(h.home.textContent.includes('MP 238'));assert(h.home.textContent.includes('直線距離 51 m'));
  assert(h.home.textContent.includes('応募版の写真 2枚'));assert(!h.home.textContent.includes('この番号は応募版の実MP台帳に未収録です。'));
});
test('scenario distances only use the active scenario coordinates, never the real-MP registry', () => {
  const f={lat:33,lon:130}, summary={key:'nakama',stops:[{id:'513',lat:33,lon:131},{id:'off',lat:33,lon:130}],scenarios:[{label:'test',activeStopIds:['513'],customStops:[{id:'custom',lat:33,lon:130.1,active:true},{id:'inactive',lat:33,lon:130,active:false}]}]};
  const result=guide.planDistances(f,summary)[0]; assert.equal(result.count,2); assert.equal(result.nearest.stop.id,'custom'); assert.deepEqual(guide.planDistances(f,{...summary,key:'umi'}),[]);
  for(const label of ['A：初期213仮配置','A: 初期213仮配置','A案：初期213仮配置','初期213仮配置']) assert.equal(guide.planDistances(f,{...summary,scenarios:[{...summary.scenarios[0],label}]})[0].label,'A案：初期213仮配置');
});
test('reviewed photo files exist and guide bindings were integrated exactly once', () => {
  for(const stop of guide.validate(source).stops) for(const photo of stop.photos) assert(fs.existsSync(__dirname+'/../'+photo.url));
  const html=fs.readFileSync(__dirname+'/../index.html','utf8'); assert.equal((html.match(/id="landmark-guide"/g)||[]).length,1); assert.equal((html.match(/data-landmark-open/g)||[]).length,2); assert(html.includes('window.LandmarkGuide.init(window.PlannerUI)')); assert(html.includes('window.LandmarkGuide.draw({map,xy,region:m,search})'));
});
test('facility relocation note is rendered; refresh removes withdrawn photos and failure does not restore them', async()=>{
  const first={schemaVersion:1,stops:[{id:'625',name:'病院周辺',lat:33,lon:130,photos:[{url:'public-data/photos/625.jpg',caption:'待機場所の写真'}],videos:[]}],facilities:[{id:'hospital',name:'なかま病院',lat:33,lon:130,pointStatus:'representative',candidateMpIds:['625'],note:'新棟に移転済み。旧棟の入口とは区別。'}]};
  const second=structuredClone(first);second.stops[0].photos=[];
  const h=uiHarness([first,second,Error('network unavailable')]);assert.equal(await h.guide.init(h.planner),true);assert(h.home.textContent.includes('新棟に移転済み'));
  h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent==='写真・動画と確認状況').click();
  assert(h.descendants(h.body).some(n=>n.tagName==='img'));
  assert.equal(await h.guide.refresh(),true);assert.equal(h.descendants(h.body).filter(n=>n.tagName==='img').length,0);
  h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent==='写真・動画と確認状況').click();assert(h.body.textContent.includes('写真は応募版に未収録'));
  assert.equal(await h.guide.refresh(),false);assert.equal(h.descendants(h.body).filter(n=>n.tagName==='img').length,0);assert(h.home.textContent.includes('公開収録データは未読込'));
});
test('region change cancellation prevents guide map focus', async()=>{
  const fixture={schemaVersion:1,stops:[{id:'513',name:'イオン',lat:33,lon:130,photos:[],videos:[]}],facilities:[{id:'aeon',name:'イオンなかま店',lat:33,lon:130,candidateMpIds:['513']}]};
  const h=uiHarness([fixture]);await h.guide.init(h.planner);
  h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent==='参考位置を見る').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.counts().regionCalls,1);assert.equal(h.counts().focusCount,0);assert(h.home.textContent.includes('中間市へ切り替えられませんでした'));
});
test('search alias selects the matching facility and no-result search clears all stale details', async()=>{
  const fixture={schemaVersion:1,stops:[{id:'641',name:'学校の乗り場',lat:33,lon:130,photos:[],videos:[]},{id:'625',name:'病院の乗り場',lat:33.01,lon:130,photos:[],videos:[]}],facilities:[{id:'school',name:'中間南小学校',lat:33,lon:130,candidateMpIds:['641'],pointNote:'学校の代表点説明'},{id:'hospital',name:'なかま病院',aliases:['新中間病院'],lat:33.01,lon:130,candidateMpIds:['625'],pointNote:'病院の代表点説明'}]};
  const h=uiHarness([fixture]);await h.guide.init(h.planner);
  assert(h.home.textContent.includes('学校の代表点説明'));
  const search=h.nodes.find(n=>n.id==='lg-search');
  search.value='新中間病院';for(const f of search.events.input)f({target:search});
  assert(h.home.textContent.includes('病院の代表点説明'));assert(!h.home.textContent.includes('学校の代表点説明'));
  const namedCandidates=h.descendants(h.home).find(n=>n.attrs.class==='lg-cards');assert(!namedCandidates.textContent.includes('学校の乗り場'));assert(namedCandidates.textContent.includes('病院の乗り場'));
  search.value='一致しない検索';for(const f of search.events.input)f({target:search});
  assert(h.home.textContent.includes('0施設'));assert(!h.home.textContent.includes('病院の代表点説明'));assert(!h.home.textContent.includes('病院の乗り場'));
  assert.equal(h.descendants(h.home).filter(n=>n.tagName==='button'&&n.textContent==='写真・動画と確認状況').length,0);
  search.value='';for(const f of search.events.input)f({target:search});assert(h.home.textContent.includes('学校の代表点説明'));
});


test('map selection distinguishes one active MP from facility candidates and clears on facility change', async()=>{
  const fixture={schemaVersion:1,stops:[
    {id:'513',name:'イオン入口',lat:33,lon:130,photos:[],videos:[]},
    {id:'628',name:'通谷西向き',lat:33.001,lon:130,photos:[],videos:[]},
    {id:'629',name:'本館入口',lat:33.002,lon:130,photos:[],videos:[]}
  ],facilities:[
    {id:'aeon',name:'イオン',lat:33,lon:130,candidateMpIds:['513','628']},
    {id:'hall',name:'会館',lat:33.002,lon:130,candidateMpIds:['629']}
  ]};
  const h=uiHarness([fixture]);await h.guide.init(h.planner);
  const canvas=new h.body.constructor('canvas');canvas.setAttribute('id','planner-map');h.body.append(canvas);
  canvas.getBoundingClientRect=h.body.getBoundingClientRect=()=>({left:0,top:0,width:600,height:400});h.body.clientLeft=0;h.body.clientTop=0;
  const context={map:{width:600,height:400},xy:s=>[100,100+(s.lat-33)*10000],region:{key:'nakama'}};
  h.guide.draw(context);
  const marker=id=>h.nodes.find(n=>n.attrs.class==='lg-marker'&&n.title==='実MP '+id+' '+fixture.stops.find(s=>s.id===id).name);
  assert.equal(marker('513').textContent,'実MP 513');assert.equal(marker('628').textContent,'実MP 628');
  assert.equal(marker('513').classList.contains('lg-marker-active'),false);
  h.guide.setMapSelection({facilityId:'aeon',stopId:'513'});
  assert.equal(marker('513').textContent,'選択中 MP 513');assert.equal(marker('513').attrs['aria-pressed'],'true');
  assert(marker('513').classList.contains('lg-marker-active'));assert(marker('628').classList.contains('lg-marker-selected'));
  assert.equal(marker('628').classList.contains('lg-marker-active'),false);assert.equal(marker('628').attrs['aria-pressed'],'false');
  h.guide.setMapSelection({facilityId:'aeon',stopId:'629'});
  assert.equal(marker('513').textContent,'実MP 513');assert.equal(marker('513').classList.contains('lg-marker-active'),false);
  assert.equal(marker('629').textContent,'選択中 MP 629');assert(marker('629').classList.contains('lg-marker-active'));
  h.descendants(h.home).find(n=>n.tagName==='button'&&n.textContent==='会館').click();
  assert.equal(marker('629').textContent,'実MP 629');assert.equal(marker('629').classList.contains('lg-marker-active'),false);
  marker('629').click();assert.equal(marker('629').textContent,'選択中 MP 629');
  assert(h.nodes.some(n=>n.tagName==='dialog'&&n.open));
  h.guide.setMapSelection({facilityId:'hall',stopId:'unknown'});
  assert.equal(marker('629').textContent,'実MP 629');assert.equal(marker('629').attrs['aria-pressed'],'false');
  h.guide.setMapSelection({facilityId:'comparison-only-facility',stopId:'628'});
  assert.equal(marker('628').textContent,'選択中 MP 628');assert.equal(marker('513').textContent,'');
  assert.equal(marker('629').textContent,'');assert(marker('628').classList.contains('lg-marker-active'));
  h.guide.draw({...context,xy:s=>s.id==='628'?[-20,-20]:context.xy(s)});
  assert.equal(marker('628').hidden,true);assert.equal(marker('628').classList.contains('lg-marker-active'),false);assert.equal(marker('628').attrs['aria-pressed'],'false');
  h.guide.setMapSelection({facilityId:'aeon',stopId:'513'});
  assert(marker('513').classList.contains('lg-marker-active'));assert.equal(marker('628').classList.contains('lg-marker-active'),false);
  h.guide.draw({...context,region:{key:'umi'}});assert(fixture.stops.every(s=>marker(s.id).hidden));
  h.guide.draw(context);assert(fixture.stops.every(s=>!marker(s.id).hidden));
});

test('Published catalog covers every MP with a short and a regional guide, with LINE counted separately',()=>{
  const data=guide.validate(source), shorts=new Set(), areas=new Set();
  assert.equal(data.stops.length,213);
  for(const stop of data.stops){
    assert.equal(stop.videos.length,2);
    const [short,wide]=stop.videos;
    assert.ok(short.title.includes(stop.id+' '+stop.name));
    assert.match(short.url,/^https:\/\/www\.youtube\.com\/shorts\/[\w-]{11}$/);
    assert.match(wide.url,/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/);
    assert.match(wide.chapter,/^\d{1,3}:[0-5]\d$/);
    shorts.add(short.url);areas.add(wide.url);
    assert.doesNotMatch(stop.note||'',/公開動画リンクは未収録/);
  }
  assert.equal(shorts.size,213);assert.equal(areas.size,45);
  assert.ok(guide.safeURL(data.reservationGuide.url,'video'));assert.ok(!shorts.has(data.reservationGuide.url));
  for(const id of ['215','216','317','323','324'])assert.equal(data.stops.find(s=>s.id===id).videos[1].url,'https://www.youtube.com/watch?v=3nAJtECple8');
  const park=data.stops.find(s=>s.id==='429');
  assert.match(park.videos[1].title,/大辻・七重町/);assert.equal(park.lat,33.806297);assert.equal(park.lon,130.724969);
  assert.equal(park.locationDiscrepancy,undefined);assert.doesNotMatch(JSON.stringify(park),/位置相違/);
});

test('Every MP links to its own scene, including the eleven stops timed from the production footage',()=>{
  const stops=guide.validate(source).stops;
  const keys=stops.map(s=>s.videos[1].url+'@'+s.videos[1].chapter);
  assert.equal(new Set(keys).size,213);
  for(const [video,ids] of [['CdLTud87Dao',['507','508','509','510','511','512']],['hvHxGNUWmJ0',['522','525','526','527','528']]]){
    ids.forEach((id,i)=>{
      const wide=stops.find(s=>s.id===id).videos[1];
      assert.equal(wide.url,'https://www.youtube.com/watch?v='+video);
      assert.equal(wide.chapter,['00:10','00:24','00:39','00:53','01:08','01:22'][i],id);
    });
  }
});

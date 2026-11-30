const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const guide = require('../landmark-guide.js');
const source = JSON.parse(fs.readFileSync(__dirname + '/../public-data/udc2026.json', 'utf8'));
function uiHarness(bundles, plannerOverrides = {}) {
  const vm = require('node:vm'), nodes = [];
  class Element {
    constructor(tag) { this.tagName=tag; this.children=[]; this.attrs={}; this.events={}; this.style={}; this.value=''; this.open=false; this.isConnected=true; this.classList={toggle(){}}; nodes.push(this); }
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
test('published data: 169 unique real MPs; candidate references remain distinct', () => {
  const data = guide.validate(source);
  assert.equal(data.stops.length, 169); assert.equal(new Set(data.stops.map(s => s.id)).size, 169);
  assert.equal(data.facilities.length, 20); assert.equal(data.stops.filter(s => s.photos.length).length, 6); assert.equal(data.stops.filter(s => s.videos.length).length, 93);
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
  assert(guide.safeURL('https://www.youtube.com/watch?v=abcdefghijk','video'));
  assert(guide.safeURL('https://youtu.be/abcdefghijk','video'));
  for(const url of ['https://youtube.com.evil.test/watch?v=abcdefghijk','https://www.youtube.com/redirect?q=bad','https://user:pass@www.youtube.com/watch?v=abcdefghijk']) assert.equal(guide.safeURL(url,'video'),'');
});
test('scenario distances only use the active scenario coordinates, never the real-MP registry', () => {
  const f={lat:33,lon:130}, summary={key:'nakama',stops:[{id:'513',lat:33,lon:131},{id:'off',lat:33,lon:130}],scenarios:[{label:'test',activeStopIds:['513'],customStops:[{id:'custom',lat:33,lon:130.1,active:true},{id:'inactive',lat:33,lon:130,active:false}]}]};
  const result=guide.planDistances(f,summary)[0]; assert.equal(result.count,2); assert.equal(result.nearest.stop.id,'custom'); assert.deepEqual(guide.planDistances(f,{...summary,key:'umi'}),[]);
  for(const label of ['A：初期213仮配置','A: 初期213仮配置','A案：初期213仮配置','初期213仮配置']) assert.equal(guide.planDistances(f,{...summary,scenarios:[{...summary.scenarios[0],label}]})[0].label,'A案：初期213仮配置');
});
test('reviewed photo files exist and guide bindings were integrated exactly once', () => {
  for(const stop of guide.validate(source).stops) for(const photo of stop.photos) assert(fs.existsSync(__dirname+'/../'+photo.url));
  const html=fs.readFileSync(__dirname+'/../index.html','utf8'); assert.equal((html.match(/id="landmark-guide"/g)||[]).length,1); assert.equal((html.match(/data-landmark-open/g)||[]).length,2); assert(html.includes('window.LandmarkGuide.init(window.PlannerUI)')); assert(html.includes('window.LandmarkGuide.draw({map,xy,region:m})'));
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

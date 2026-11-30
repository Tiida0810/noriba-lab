const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const repo = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(repo, 'mobile-entry.js'), 'utf8');
const api = require(path.join(repo, 'mobile-entry.js'));
const base = 'https://tiida0810.github.io/noriba-lab/';

function harness(options = {}) {
  const nodes = [], storage = options.storage || new Map(), events = {}, calls = [];
  let document;
  class Element {
    constructor(tag) { this.tagName=tag; this.attrs={}; this.children=[]; this.events={}; this.open=false; this.isConnected=true; nodes.push(this); }
    setAttribute(k,v) { this.attrs[k]=String(v); if(k==='id')this.id=v; }
    append(...items) { this.children.push(...items); for(const item of items)item.parentElement=this; }
    addEventListener(k,v) { (this.events[k]??=[]).push(v); }
    fire(k) { for(const fn of this.events[k]||[])fn({preventDefault(){}}); }
    focus() { document.activeElement=this; }
    scrollIntoView() { this.scrolled=true; }
    showModal() { this.open=true; }
    close() { this.open=false; }
  }
  const body=new Element('body'), host=new Element('div'), heading=new Element('h2'), workspaceHeading=new Element('h2');
  heading.id='lg-heading'; workspaceHeading.id='workspace-screen-title';
  document={body,activeElement:body,createElement:tag=>new Element(tag),querySelector:selector=>selector==='.masthead .header-note'?host:selector==='dialog[open]'?nodes.find(n=>n.tagName==='dialog'&&n.open)||null:null,getElementById:id=>nodes.find(n=>n.id===id)||null};
  const planner={workspace:{navigate(screen,opts){calls.push({screen,opts}); return options.blocked?{ok:false,reason:'未反映の入力があります'}:{ok:true};}},loadWork(){throw Error('Never replace user work');},setRegion(){throw Error('Never replace region');}};
  const window={document,innerWidth:options.width??390,location:{href:options.href||base},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(options.storageThrows)throw Error('Storage unavailable');storage.set(k,v);}},addEventListener:(k,fn)=>{events[k]=fn;}};
  vm.runInNewContext(source,{window,URL,Number,Object,Array,module:{exports:{}},console});
  const instance=window.MobileEntry.init(planner);
  return {window,document,nodes,storage,calls,instance,events,dialog:nodes.find(n=>n.id==='mobile-entry'),button:action=>nodes.find(n=>n.attrs['data-mobile-action']===action)};
}

test('mobile first entry opens; desktop and dismissed sessions keep the current screen',()=>{
  assert.equal(api.shouldOpen({width:390,href:base,seen:false}),true);
  assert.equal(api.shouldOpen({width:900,href:base,seen:false}),true);
  assert.equal(api.shouldOpen({width:901,href:base,seen:false}),false);
  assert.equal(api.shouldOpen({width:390,href:base,seen:true}),false);
  assert.equal(api.shouldOpen({width:390,href:base+'?entry=mobile',seen:true}),true);
  assert.equal(harness({width:1440}).dialog.open,false);
});
test('publicStop, other queries, hashes and conflicting explicit entry preserve deep links',()=>{
  for(const suffix of ['?publicStop=607','?region=nakama','#field','?entry=mobile&publicStop=607','?entry=mobile#map','?entry=mobile&entry=mobile']){
    assert.equal(api.shouldOpen({width:390,href:base+suffix,seen:false}),false,suffix);
    const h=harness({href:base+suffix}); assert.equal(h.dialog.open,false); assert.equal(h.calls.length,0);
  }
});
test('the waiting-editor map return opens the existing map without opening the entry or changing audience',()=>{
  for(const width of [390,1440]){
    const h=harness({width,href:base+'?view=map'});assert.equal(h.dialog.open,false);assert.equal(h.calls.length,1);
    assert.equal(h.calls[0].screen,'map');assert.equal(h.calls[0].opts.audience,undefined);assert.equal(h.storage.size,0);
  }
  for(const suffix of ['?view=map&publicStop=607','?view=map#field','?view=other'])assert.equal(api.mapRequested(base+suffix),false);
});
test('failed guarded navigation leaves entry open, work untouched and dismissal unrecorded',()=>{
  const h=harness({blocked:true}); assert.equal(h.dialog.open,true); h.button('planning').fire('click');
  assert.equal(h.dialog.open,true); assert.equal(h.calls.length,1); assert.equal(h.storage.size,0);
  assert.match(h.document.getElementById('me-status').textContent,/未反映の入力/);
});
test('successful search uses the current audience and focuses the existing facility guide',()=>{
  const h=harness(); h.button('search').fire('click');
  assert.equal(h.dialog.open,false); assert.equal(h.calls[0].screen,'home'); assert.equal(h.calls[0].opts.audience,undefined);
  assert.equal(h.document.activeElement.id,'lg-heading'); assert.equal(h.storage.size,1);
  assert.equal(h.instance.open(),true); assert.equal(h.calls.length,1,'returning to entry does not mutate view or work');
});
test('planning and learning use existing routes with their established audiences',()=>{
  for(const [action,screen,audience] of [['planning','map','municipal'],['learning','home','learn']]){
    const h=harness(); h.button(action).fire('click'); assert.equal(h.dialog.open,false);
    assert.equal(h.calls[0].screen,screen); assert.equal(h.calls[0].opts.audience,audience);
  }
});
test('capture links retain the current app tab and identify the mobile return flow',()=>{
  const h=harness(), links=h.nodes.filter(n=>n.tagName==='a'); assert.equal(links.length,2);
  assert.deepEqual(links.map(n=>n.attrs.href),Object.values(api.captureLinks));
  for(const link of links){assert.equal(link.attrs.target,'_blank');assert.equal(link.attrs.rel,'noopener');}
  links[0].fire('click'); assert.equal(h.dialog.open,false); assert.equal(h.calls.length,0); assert.equal(h.storage.size,1);
});
test('resize back to desktop closes only the entry, without navigation or marking a choice',()=>{
  const h=harness(); h.window.innerWidth=1200; h.events.resize();
  assert.equal(h.dialog.open,false); assert.equal(h.calls.length,0); assert.equal(h.storage.size,0);
});
test('storage failure does not prevent using the app',()=>{
  const h=harness({storageThrows:true}); h.button('learning').fire('click'); assert.equal(h.dialog.open,false);
});
test('the hook preserves existing local text fixes and all inline scripts parse',()=>{
  const html=fs.readFileSync(path.join(repo,'index.html'),'utf8');
  assert.match(html,/応募版の案内画面には実MP169地点・登録写真169地点338枚・公開動画リンク93地点を収録しています。/);
  assert.match(html,/この台帳は利用者が登録した地点・写真・動画を扱い、応募版の公開案内とは保存先が別です。/);
  assert.equal(html.split('if(window.MobileEntry)window.MobileEntry.init(window.PlannerUI);').length,2);
  let count=0; for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if(/\bsrc=/.test(match[1])||!match[2].trim())continue;
    new vm.Script(match[2],{filename:'index-inline-'+(++count)});
  }
  assert.equal(count,10);
});

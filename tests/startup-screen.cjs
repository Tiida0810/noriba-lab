const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const repo = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(repo, 'startup-screen.js'), 'utf8');
const base = 'https://tiida0810.github.io/noriba-lab/';

function harness(options = {}) {
  const root = {dataset:{}}, elements = new Map(), docEvents = {}, events = {}, timers = new Map();
  let nextTimer = 0;
  function mount() {
    for (const id of ['loading-panel','loading-title','loading-message','loading-error-detail','loading-error-text','loading-retry']) {
      elements.set(id, {id, hidden:['loading-error-detail','loading-retry'].includes(id), textContent:''});
    }
  }
  if (!options.beforeBody) mount();
  const document = {documentElement:root,getElementById:id=>elements.get(id)||null,addEventListener:(type,fn)=>{(docEvents[type]??=[]).push(fn);}};
  const window = {document,location:{href:options.href||base},addEventListener:(type,fn)=>{(events[type]??=[]).push(fn);},setTimeout:(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)};
  for (const name of ['NoribaWorkspace','NoribaWorkspaceConfig','NoribaRegionEntry']) if(name!==options.missing)window[name]={};
  vm.runInNewContext(source,{window,URL,Array,Object,String,Error});
  return {api:window.NoribaStartup,root,elements,timers,window,mount,fire:(type,event={})=>{for(const fn of events[type]||[])fn(event);},domReady:()=>{for(const fn of docEvents.DOMContentLoaded||[])fn();},timer:ms=>{const pair=[...timers].find(([,timer])=>timer.ms===ms);assert(pair,'Timer '+ms+' should exist');timers.delete(pair[0]);pair[1].fn();}};
}

test('startup gate matches shared entry URLs and preserves all legacy deep links',()=>{
  const api=harness().api;
  for(const suffix of ['', '?entry=mobile','?workspace=nakama','?workspace=learning','?workspace=regional','?workspace=local'])assert.equal(api.requested(base+suffix),true,suffix);
  for(const suffix of ['?publicStop=513','?region=nakama','?view=map','#field','?v=8.32.4','?entry=other','?workspace=nakama&workspace=learning','?workspace=nakama#map','?entry=mobile&publicStop=513']) {
    const h=harness({href:base+suffix});assert.equal(h.api.active,false,suffix);assert.equal(h.api.getState().phase,'inactive');assert.equal(h.root.dataset.noribaStartup,undefined);assert.equal(h.timers.size,0);
    assert.equal(h.api.fail(Error('unrelated')),false);h.api.complete();assert.equal(h.elements.get('loading-panel').hidden,false,'legacy loading ownership must be preserved');
  }
  assert.equal(api.requested('not a URL'),false);
});

test('boot remains pending until the shared shell explicitly completes',()=>{
  const h=harness();assert.equal(h.api.active,true);assert.equal(h.root.dataset.noribaStartup,'pending');
  h.api.coreReady();assert.equal(h.api.getState().phase,'pending');assert.equal(h.elements.get('loading-panel').hidden,false);assert.match(h.elements.get('loading-message').textContent,/入口/);
  h.api.complete();assert.equal(h.api.active,false);assert.equal(h.api.getState().phase,'complete');assert.equal(h.root.dataset.noribaStartup,undefined);assert.equal(h.elements.get('loading-panel').hidden,true);assert.equal(h.timers.size,0);
  assert.equal(h.api.fail(Error('late unrelated error')),false);assert.equal(h.elements.get('loading-panel').hidden,true);
});

test('core failure shows retry and the actual reason while preserving the startup surface',()=>{
  const h=harness();assert.equal(h.api.fail(Error('地域データを展開できません')),true);
  assert.equal(h.api.getState().phase,'error');assert.equal(h.api.active,true);assert.equal(h.root.dataset.noribaStartup,'error');assert.equal(h.elements.get('loading-panel').hidden,false);
  assert.equal(h.elements.get('loading-error-text').textContent,'地域データを展開できません');assert.equal(h.elements.get('loading-error-detail').hidden,false);assert.equal(h.elements.get('loading-retry').hidden,false);assert.equal(h.timers.size,0);
});

test('missing required shell modules produce an actionable startup error',()=>{
  for(const missing of ['NoribaWorkspace','NoribaWorkspaceConfig','NoribaRegionEntry']) {
    const h=harness({missing});h.api.coreReady();assert.equal(h.api.getState().phase,'error',missing);assert.match(h.elements.get('loading-error-text').textContent,new RegExp(missing));assert.equal(h.elements.get('loading-retry').hidden,false);
  }
});

test('a dependency failure before body exists is rendered when the DOM becomes available',()=>{
  const h=harness({beforeBody:true});h.fire('error',{target:{src:base+'workspace-shell.js?v=8.32.4'}});
  assert.equal(h.api.getState().phase,'error');assert.equal(h.root.dataset.noribaStartup,'error');
  h.mount();h.domReady();assert.equal(h.elements.get('loading-panel').hidden,false);assert.match(h.elements.get('loading-error-text').textContent,/workspace-shell\.js/);assert.equal(h.elements.get('loading-retry').hidden,false);
});

test('unrelated image resource errors do not replace the startup state',()=>{
  const h=harness();h.fire('error',{target:{src:base+'public-data/photos/513.jpg'}});assert.equal(h.api.getState().phase,'pending');assert.equal(h.elements.get('loading-error-detail').hidden,true);
});

test('slow and timed-out startup gives a visible explanation and retry',()=>{
  const h=harness();h.timer(45000);assert.equal(h.api.getState().phase,'pending');assert.match(h.elements.get('loading-message').textContent,/時間がかかっています/);
  h.timer(120000);assert.equal(h.api.getState().phase,'error');assert.match(h.elements.get('loading-error-text').textContent,/時間内/);assert.equal(h.elements.get('loading-retry').hidden,false);assert.equal(h.timers.size,0);
});

test('a delayed successful shell can finish after a timeout',()=>{
  const h=harness();h.timer(120000);h.api.complete();assert.equal(h.api.getState().phase,'complete');assert.equal(h.root.dataset.noribaStartup,undefined);assert.equal(h.elements.get('loading-panel').hidden,true);
  assert.equal(h.elements.get('loading-error-detail').hidden,true);assert.equal(h.elements.get('loading-retry').hidden,true);assert.equal(h.elements.get('loading-error-text').textContent,'');
});
test('the waiting decoration is removed with its status and does not alter its text',()=>{
  const h=harness(), host={child:null,textContent:'準備中',querySelector(){return this.child},appendChild(item){assert.equal(this.child,null);this.child=item}};
  h.window.document.createElement=()=>({setAttribute(k,v){this[k]=v}});
  h.api.showBus(host); h.api.showBus(host);
  assert.equal(host.child.className,'noriba-pass');
  assert.equal(host.child['aria-hidden'],'true');
  assert.equal(host.textContent,'準備中');
  h.api.complete();
  assert.equal(h.elements.get('loading-panel').hidden,true);
  assert.equal(h.timers.size,0);
});

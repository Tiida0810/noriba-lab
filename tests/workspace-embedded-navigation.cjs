'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../workspace-embedded-navigation.js');
const baseURL='https://tiida0810.github.io/noriba-lab/';
const context=(profile='nakama',page='waiting.html')=>({baseURL,profile,documentURL:baseURL+'field/'+page+'?from=workspace'+(profile==='local'?'&region=local_123':'')});

test('embedded field links return to the parent entrance or the same profile map',()=>{
  for(const profile of ['nakama','local']){
    for(const href of ['../','../index.html','../?entry=mobile'])assert.deepEqual(api.resolve(href,context(profile)),{kind:'entrance'});
    assert.deepEqual(api.resolve('../?view=map',context(profile)),{kind:'task',id:profile==='local'?'D1-search':'N1-search'});
  }
});

test('photo, waiting and handoff links use matching parent tasks and retain region identity',()=>{
  for(const profile of ['nakama','local']){
    const prefix=profile==='local'?'D':'N',ctx=context(profile);
    for(const href of ['index.html','index.html?from=waiting'])assert.deepEqual(api.resolve(href,ctx),{kind:'task',id:prefix+'2-memo'});
    assert.deepEqual(api.resolve('index.html#handoff',ctx),{kind:'task',id:prefix+'8-handoff'});
    assert.deepEqual(api.resolve('waiting.html',context(profile,'index.html')),{kind:'task',id:prefix+'3-waiting'});
  }
  assert.deepEqual(api.resolve('index.html?from=workspace&region=local_123',context('local')),{kind:'task',id:'D2-memo'});
  assert.equal(api.resolve('index.html?from=workspace&region=another',context('local')),null);
  assert.equal(api.resolve('index.html?region=local_123',context()),null);
});

test('external, download targets, hashes and unrelated deep links remain ordinary navigation',()=>{
  for(const href of ['#handoff','#capture','../?publicStop=109','../?view=map#field','../?entry=mobile&view=map','../?workspace=nakama','waiting.html?mp=109','index.html#unknown','index.html?region=a&region=a','https://example.com/','mailto:info@example.com','../SOURCE_NOTICES.html'])assert.equal(api.resolve(href,context()),null,href);
  assert.equal(api.resolve('../', {...context(),documentURL:baseURL+'SOURCE_NOTICES.html'}),null);
  assert.equal(api.resolve('../?view=map',context('regional')),null);
  assert.equal(api.resolve('index.html',context('learning')),null);
});

function harness(profile='nakama'){
  const listeners=new Set(),calls=[];
  const document={body:{dataset:{}},addEventListener:(kind,fn)=>listeners.add(fn),removeEventListener:(kind,fn)=>listeners.delete(fn)};
  const frame={contentDocument:document,contentWindow:{location:{href:context(profile).documentURL}},ownerDocument:{baseURI:baseURL}};
  const options={profile:()=>profile,shell:{showEntrance(){calls.push('entrance');return {ok:true};},openTask(id){calls.push(id);return {ok:true};},announce(message){calls.push(message);}}};
  function click(href,attributes={},extra={}){
    const link={getAttribute:key=>key==='href'?href:attributes[key]??null,hasAttribute:key=>Object.hasOwn(attributes,key),closest:()=>link};
    let prevented=false;const event={target:link,button:0,preventDefault(){prevented=true;},...extra};
    for(const fn of listeners)fn(event);
    return prevented;
  }
  return {document,frame,options,calls,listeners,click};
}

test('binding twice dispatches once and keeps iframe contents intact when switching',()=>{
  const h=harness();assert.equal(api.bind(h.frame,h.options).ok,true);assert.equal(api.bind(h.frame,h.options).alreadyBound,true);assert.equal(h.listeners.size,1);
  assert.equal(h.document.body.dataset.nwEmbedded,'true');
  assert.equal(h.click('../?view=map'),true);assert.deepEqual(h.calls,['N1-search']);
  assert.equal(h.frame.contentWindow.location.href,context().documentURL);
  h.options.shell.openTask=id=>{h.calls.push('blocked:'+id);return {ok:false,reason:'入力を確認してください'};};
  assert.equal(h.click('index.html'),true);assert.deepEqual(h.calls.slice(1),['blocked:N2-memo','入力を確認してください']);
  assert.equal(h.frame.contentDocument,h.document);
});

test('new-tab, modifier, download and previously handled clicks are not intercepted',()=>{
  const h=harness();api.bind(h.frame,h.options);
  for(const attributes of [{target:'_blank'},{target:'_parent'},{download:''}])assert.equal(h.click('index.html',attributes),false);
  for(const extra of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1},{defaultPrevented:true}])assert.equal(h.click('index.html',{},extra),false);
  assert.equal(h.click('../?publicStop=109'),false);assert.equal(h.click('#handoff'),false);assert.equal(h.calls.length,0);
});

test('replacement iframe documents get one listener and old documents are detached',()=>{
  const h=harness('local');api.bind(h.frame,h.options);
  const next=new Set(),replacement={body:{dataset:{}},addEventListener:(kind,fn)=>next.add(fn),removeEventListener:(kind,fn)=>next.delete(fn)};
  h.frame.contentDocument=replacement;assert.equal(api.bind(h.frame,h.options).alreadyBound,false);assert.equal(h.listeners.size,0);assert.equal(next.size,1);
  assert.equal(replacement.body.dataset.nwEmbedded,'true');
  assert.equal(api.bind({get contentDocument(){throw Error('cross-origin');}},h.options).ok,false);
  assert.equal(api.bind(null,h.options).ok,false);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const config = require('../workspace-config.js');
const app = path.resolve(__dirname,'..');
const html = fs.readFileSync(path.join(app,'index.html'),'utf8');
const routeLiteral=html.match(/const ROUTES=(\{learn:\[[^\n]+?\});/);
assert(routeLiteral,'existing workspace route declaration');
const routes=vm.runInNewContext('('+routeLiteral[1]+')');
const expected={learning:{prefix:'L',count:6,audience:'learn'},regional:{prefix:'T',count:8,audience:'municipal'},nakama:{prefix:'N',count:8,audience:'municipal'},local:{prefix:'D',count:8,audience:'municipal'}};

test('existing profiles retain their categories and imported-region work has a separate eight-category profile',()=>{
  assert.deepEqual(config.profiles.map(profile=>profile.id),Object.keys(expected));
  for(const profile of config.profiles){const spec=expected[profile.id];assert.equal(profile.audience,spec.audience);assert.deepEqual(profile.categories.map(category=>category.id),Array.from({length:spec.count},(_,index)=>spec.prefix+(index+1)));}
  assert.deepEqual(config.entranceProfiles.map(p=>p.id),['learning','regional','nakama']);
  assert.equal(config.getProfile('local').entrance,false);
  assert.equal(config.profiles.reduce((n,profile)=>n+profile.categories.length,0),30);
});

test('every task has a unique stable identity and belongs to its own category',()=>{
  const ids=[];
  for(const profile of config.profiles)for(const category of profile.categories){
    assert(category.tasks.length>0,category.id);assert(category.title.trim());
    for(const task of category.tasks){assert(task.id.startsWith(category.id+'-'),task.id);assert(task.label.trim(),task.id);ids.push(task.id);assert.equal(config.getTask(task.id),task);}
    if(category.defaultTask)assert(category.tasks.some(task=>task.id===category.defaultTask),category.id+' default target');
  }
  assert.equal(new Set(ids).size,ids.length);assert.equal(config.getProfile('missing'),undefined);assert.equal(config.getTask('missing'),undefined);
});

test('every in-app task resolves to an existing route for that entrance audience',()=>{
  for(const profile of config.profiles)for(const category of profile.categories)for(const task of category.tasks){
    if(task.href){assert.equal(task.route,null,task.id);continue;}
    assert(routes[profile.audience].includes(task.route),task.id+' -> '+task.route);
    assert(task.selector || task.custom,task.id+' must identify existing content or a custom host');
    if(task.kind==='map')assert.equal(task.route,'map',task.id);
  }
});

test('embedded files exist in the app and cannot escape the local application',()=>{
  const base=new URL('https://local.example/app/');
  for(const profile of config.profiles)for(const category of profile.categories)for(const task of category.tasks){
    if(!task.href)continue;
    const url=new URL(task.href,base);assert.equal(url.origin,base.origin,task.id);assert(url.pathname.startsWith('/app/'),task.id);
    const target=path.resolve(app,decodeURIComponent(url.pathname.slice('/app/'.length)));
    assert(target.startsWith(app+path.sep),task.id);assert(fs.statSync(target).isFile(),task.id);
  }
});

test('critical photo, waiting-area, real-position comparison and save handoffs stay reachable',()=>{
  assert.equal(config.getTask('N1-search').facilities,true);
  for(const id of ['N6-html','D6-html'])assert.equal(config.getTask(id).focus,'#pfe-source');
  assert.match(config.getTask('N3-waiting').href,/^field\/waiting\.html/);
  assert.equal(config.getTask('N4-baseline').custom,'real-baseline');
  assert.match(config.getTask('N8-handoff').href,/^field\/index\.html/);
  for(const id of ['L6-work','T8-work','N8-work'])assert.match(config.getTask(id).selector,/#workspace-save-help/);
  for(const id of ['L6-package','T8-package','N8-package'])assert.match(config.getTask(id).selector,/#municipality-import-panel/);
});

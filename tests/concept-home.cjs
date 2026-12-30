'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const shell=read('workspace-shell.js');
const home=shell.split('home.innerHTML=`')[1].split('`;')[0];

test('the two public purposes point to the unchanged four actions without numbered headings',()=>{
  assert.deepEqual([...home.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]),['地域の交通を学ぶ','地域の交通を調べる・考える']);
  assert.deepEqual([...home.matchAll(/data-nw-profile="([^"]+)"/g)].map(m=>m[1]).sort(),require('../workspace-config.js').entranceProfiles.map(p=>p.id).sort());
  assert.equal(home.split('id="nw-add-region"').length,2);
  assert.match(home,/どなたでも、すべての機能をお試しいただけます/);
  assert.match(home,/中間市の乗り場<\/strong><small>確認・案内作成・配置の検証/);
  assert.doesNotMatch(home,/nw-entry-number|試作|想定図/);
  assert.doesNotMatch(read('workspace-region-entry.js')+shell,/[①②③④]|04 \/ 新しい地域/);
});

test('landing photo matches the caption and the home assets have a fresh cache key',()=>{
  const stop=JSON.parse(read('public-data/udc2026.json')).stops.find(s=>s.id==='126');
  assert(home.includes(stop.name));
  const photo=stop.photos[1].url;
  assert(fs.existsSync(path.join(__dirname,'..',photo)));
  assert(read('workspace-shell.css').includes(photo));
  const index=read('index.html');
  assert(index.includes('workspace-shell.js?v=fleet1'));
  assert(index.includes('workspace-shell.css?v=8.38.2-film1'));
  assert(index.includes('workspace-region-entry.js?v=8.34.0'));
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib');
const data=require('../nakama-economy.js'),engine=require('../economic-mesh.js');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const html=read('index.html'),ctx={};
const pos=html.indexOf("const VERSION = 'straight-line-circle-gap-1'");
const start=html.lastIndexOf('(function (global)',pos),end=html.indexOf('})(typeof window',pos);
vm.runInNewContext(html.slice(start,html.indexOf(';',end)+1),ctx);
const payload=read('region-data-runtime/nakama-part-001.js').match(/H4sI[A-Za-z0-9+/=]+/)[0];
const m=JSON.parse(zlib.gunzipSync(Buffer.from(payload,'base64')));
const a=html.indexOf('  const nakamaEmptyMeshes=');
vm.runInNewContext(html.slice(a,html.indexOf('  const clone=',a)),ctx);
ctx.applyCensusZeros(m);
const grid=engine.join(data,m),mp=require('../public-data/udc2026.json').stops;
const results=(targets=mp,radius=300)=>engine.evaluate(grid,targets,ctx.CircleGapModel,radius);
const rows=results(),all=engine.summarize(rows,0),g=all.groups;
test('Nakama: economic data match every 500 m census centre and published city-centre subtotals',()=>{
 assert.equal(grid.length,59);assert.equal(data.industry.length,18);
 assert.equal(g.total.population,40045);assert.equal(g.total.sites,1454);assert.equal(g.total.jobs,11370);
 assert.equal(data.empty.length,5);
 for(const c of grid){
  assert.equal(c.vals[1]===0,data.empty.includes(c.id));
  for(let i=1;i<=2;i++)assert(c.vals.slice(i+2).filter((v,j)=>j%2===0).reduce((s,v)=>s+v,0)<=c.vals[i]);
 }
 assert.throws(()=>engine.join({...data,cells:{}},m));
});
test('Registered MP reference and distances: all industries and manufacturing',()=>{
 assert.equal(mp.length,213);assert.equal(g.outside.count,13);assert.equal(g.outside.jobs,1914);
 assert.equal(g.outside.population,308);assert.equal(g.outside.sites,108);assert.equal(g.outside.candidates,8);
 const south=all.cells.find(c=>c.id==='503055851');
 assert.equal(south.population,0);assert.equal(south.jobs,554);assert.equal(south.sites,14);
 assert.equal(south.nearest,mp.find(p=>p.id==='121').name);assert.equal(Math.round(south.distance),362);
 const industry=engine.summarize(rows,1);
 assert.equal(industry.cells.find(c=>c.id===south.id).jobs,499);
 assert.equal(industry.groups.outside.jobs,1098);
 for(const [radius,jobs] of [[200,2458],[400,793],[500,531]])assert.equal(engine.summarize(results(mp,radius),0).groups.outside.jobs,jobs);
});
test('Added MP only affects the selected plan. Duplicates do not double count.',()=>{
 const center=grid.find(c=>c.id==='503055851');
 const other=engine.summarize(results([...mp,{id:'new',lat:center.lat,lon:center.lon}]),0);
 assert.equal(other.groups.outside.jobs,1914-554);assert.equal(g.outside.jobs,1914);
 assert.equal(engine.summarize(results([...mp,...mp]),0).groups.inside.jobs,g.inside.jobs);
 assert.equal(engine.summarize(results([]),0).groups.unknown.count,59);
 assert.equal(engine.summarize(results([{id:'missing',lat:null,lon:null}]),0).groups.unknown.count,59);
});
test('Switching industries preserves residents; omitted job values are never zeros',()=>{
 for(let i=0;i<data.industry.length;i++){
  const r=engine.summarize(rows,i).groups;
  assert.equal(r.total.population,g.total.population);assert.equal(r.inside.jobs+r.outside.jobs,r.total.jobs);
 }
 const vals=rows[0].vals.slice();vals[2]=null;
 assert.equal(engine.summarize([{...rows[0],vals}],0).groups.total.jobs,null);
});

test('MP518 and city hall use distinct points, with both north and south included',()=>{
 const hall=require('../public-data/udc2026.json').facilities.find(f=>f.id==='nakama_city_hall');
 const policy=require('../facility-policy.js');
 const point=policy.apply(m).facilities.find(f=>f.id==='lm:dcf34da5e311c9f5');
 assert.deepEqual([point.lat,point.lon,point.z],[33.816699,130.709026,9.9]);
 assert.equal(point.evaluationHold,false);assert.equal(point.physicalEntranceVerified,false);
 assert.deepEqual([hall.lat,hall.lon],[point.lat,point.lon]);
 const stop=mp.find(x=>x.id==='518');
 assert.deepEqual([stop.lat,stop.lon],[33.816301,130.70893]);
 const e=engine.estimate(data,stop,16,300);
 assert.equal(e.parts.length,4);assert.equal(e.jobs,138);
 assert.equal(e.parts.find(t=>t.id==='503055862').jobs,252);
 assert.equal(e.parts.find(t=>t.id==='503055764').jobs,53);
 assert.equal(engine.estimate(data,stop,16,500).jobs,286);
 assert.equal(engine.estimate(data,stop,0,300).jobs,400);
 assert.equal(engine.estimate(data,stop,0,500).jobs,1024);
});
test('Area-weighted discs include adjacent cells for all 213 real MP without duplicates',()=>{
 assert.equal(Object.keys(data.neighbours).length,181);
 assert(Math.abs(engine.rectangleArea(0,0,500,500,300)-Math.PI*300**2/4)<1e-6);
 assert.equal(engine.estimate(data,{lat:34,lon:131},0,300).jobs,null);
 let external=0;
 for(const stop of mp){
  for(let i=0;i<data.industry.length;i++){
   let prev=0;
   for(const r of [300,500]){
    const e=engine.estimate(data,stop,i,r);
    assert(Math.abs(e.area-Math.PI*r*r)<.01);
    assert.equal(new Set(e.parts.map(t=>t.id)).size,e.parts.length);
    assert(e.parts.every(t=>t.fraction>0&&t.fraction<=1));
    assert(Number.isFinite(e.jobs)&&e.jobs>=prev);
    prev=e.jobs;
    if(e.parts.some(t=>t.adjacent))external++;
   }
  }
 }
 assert(external>0);
});

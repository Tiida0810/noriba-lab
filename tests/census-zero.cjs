'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('index.html'),mark=html.indexOf("const VERSION='planning-region-store-");
const start=html.lastIndexOf('(function(global){',mark),end=html.indexOf('\n})(',mark);
const ctx={Response,Blob,DecompressionStream,atob,Uint8Array};
vm.runInNewContext(html.slice(start,html.indexOf(';',end)+1),ctx);
const encoded=read('region-data-runtime/nakama-part-001.js').match(/registerChunk\("nakama",0,1,"([^"]+)"/)[1];
const raw=JSON.parse(zlib.gunzipSync(Buffer.from(encoded,'base64')));
test('Nakama 2020: only verified empty census meshes change in all three scopes',async()=>{
  const store=ctx.PlanningRegionStoreFactory.create({header:{defaultMunicipality:'nakama'},
    catalog:[{key:'nakama',stub:{},datasetSignature:raw.datasetSignature}],blobs:{nakama:encoded}});
  const m=await store.load('nakama');
  let checked=0;
  for(const [i,layer] of m.populationLayers.entries()){
    const original=raw.populationLayers[i];
    if(layer.source!=='census'){assert.equal(JSON.stringify(layer),JSON.stringify(original));continue;}
    checked++;
    const small=layer.resolutionM===250;
    assert.equal(layer.points.filter(p=>p.population===0).length,small?49:4);
    for(const [j,p] of layer.points.entries()){
      const prev=original.points[j];
      if(prev.population!==null){assert.equal(JSON.stringify(p),JSON.stringify(prev));continue;}
      assert.equal(prev.populationStatus,'source_row_absent_not_zero');
      assert.equal(p.populationStatus,'census_verified_zero');
      assert.equal(p.population,0);assert.equal(p.age65,0);
    }
    if(layer.scope==='municipal_centres'){
      assert.equal(layer.points.reduce((sum,p)=>sum+p.population,0),small?40142:40045);
      if(small){
        const at=id=>layer.points.find(p=>p.meshId===id).population;
        assert.equal(at('5030558531'),1);assert.equal(at('5030558513'),0);
      }
    }
  }
  assert.equal(checked,6);
});
test('Unverified gaps, unrelated data and confidential age groups are preserved',()=>{
  const helper=html.indexOf('  const nakamaEmptyMeshes=',mark);
  vm.runInNewContext(html.slice(helper,html.indexOf('  const clone=',helper)),ctx);
  const l=raw.populationLayers.find(l=>l.source==='census'&&l.resolutionM===250);
  const p=l.points.find(p=>p.population===null);
  function apply(region={},layer={},point={}){
    const obj={key:raw.key,officialCode:raw.officialCode,...region,populationLayers:[{...l,...layer,points:[{...p,...point}]}]};
    ctx.applyCensusZeros(obj);
    return obj.populationLayers[0].points[0];
  }
  for(const args of [[{importMetadata:{}}],[{key:'other'}],[{officialCode:'00000'}],[{},{year:2025}],
    [{},{sourceDefinition:{memberSha256:'changed'}}],[{},{source:'official_projection'}],
    [{},{},{meshId:'0000000000'}],[{},{},{populationStatus:'missing'}]])assert.equal(apply(...args).population,null);
  const merged=apply({},{},{ageStatus:'merged_publication',ageGroupId:'group'});
  assert.equal(merged.age65,null);assert.equal(merged.ageStatus,'merged_publication');
});

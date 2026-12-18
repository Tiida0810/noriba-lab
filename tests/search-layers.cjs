'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=require('node:fs').readFileSync(__dirname+'/../index.html','utf8');
function load(){
  let searching=true;
  const context={state:{municipalityKey:'nakama',layers:{population:true,populationStatus:true},viewPreferences:{}},
    window:{NoribaWorkspace:{isFacilitySearch:()=>searching}},
    circleGapSettings:()=>context.state.viewPreferences.circleGap||{showRoadSymbols:false},
    normalizeCircleGapSettings:v=>v,clone:v=>({...v}),guardLearningInputs:()=>false,
    refreshCircleGapControls(){},updateCoverageLegend(){},requestDraw(){},recordEdit(){}};
  vm.createContext(context);
  const from=html.indexOf('const searchViews=new Map()');
  vm.runInContext('let circleGapUiKey;'+html.slice(from,html.indexOf('function syncMapLayers(',from)),context);
  for(const name of ['circleGapActive','setCircleGapSettings','drawCircleGapOverlay']){
    const pos=html.indexOf('  function '+name+'(');
    vm.runInContext(html.slice(pos,html.indexOf('\n  function ',pos+5)),context);
  }
  context.search=v=>searching=v;
  return context;
}
test('search layer choices survive task switching without replacing planning layers or crossing regions',()=>{
  const c=load(),v=c.searchView();
  assert(v.stops&&v.facilities&&!v.allFacilities&&!v.population&&!c.statusVisible());
  v.stops=false;v.population=true;
  c.search(false);assert.equal(c.displayLayers(),c.state.layers);assert(c.statusVisible());
  c.search(true);c.state.municipalityKey='another';assert(!c.displayLayers().population&&c.displayLayers().stops);
  c.state.municipalityKey='nakama';assert(c.displayLayers().population&&!c.displayLayers().stops);
});
test('circle and symbol switches agree in search and comparison',()=>{
  for(const mode of [true,false]){
    const c=load();c.search(mode);c.displayLayers().populationStatus=true;
    c.setCircleGapSettings({showCircles:true});assert(c.statusVisible());
    c.setCircleGapSettings({showRoadSymbols:false});assert(!c.statusVisible());
    c.setCircleGapSettings({showCircles:false,showOutside:true});assert(!c.statusVisible());
    c.setCircleGapSettings({showRoadSymbols:true});assert(c.statusVisible());
    c.setCircleGapSettings({showOutside:false});assert(c.statusVisible());
  }
});
test('circle transparency scales the outside, inside and perimeter together',()=>{
  const c=load(),a=[];
  Object.assign(c,{circleGapReport:()=>({circles:[{}]}),geographyDisplayContext:()=>({target:{polygons:[{}]}}),
    region:()=>({}),document:{createElement:()=>({getContext:()=>({fill(){},clearRect(){}})})},
    circleGapCirclePath(){},circleGapBoundaryPath(){}});
  c.state.map={width:200,height:100};c.setCircleGapSettings({showCircles:true,showOutside:true});
  const ctx={globalAlpha:.5,save(){this.prev=this.globalAlpha},restore(){this.globalAlpha=this.prev},clip(){},stroke(){a.push(this.globalAlpha)},drawImage(){a.push(this.globalAlpha)}};
  c.drawCircleGapOverlay(ctx);assert.deepEqual(a,[.1,.085,.36]);assert.equal(ctx.globalAlpha,.5);
});

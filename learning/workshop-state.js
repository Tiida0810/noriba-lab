'use strict';
const WorkshopState=(()=>{
  const base=typeof require==='function'?require('./state.js'):Grade6State;
  const catalog=typeof require==='function'?require('./activities.js'):activities;
  const order=[['11','12','13','14'],['21','22','23','24'],['31','32','33','34'],
    ['41','42','43','plan','investigate'],['51','52','shareIssues','shareIdeas','54'],['61','62','63','64']];
  const keys=order.map(row=>row.flatMap(id=>Object.keys(catalog[id]?.fields||{})));
  function initial(){
    return {type:base.initial().type,version:3,firstLesson:base.initial().firstLesson,n:1,s:0,
      steps:Array(6).fill(-1),reached:Array(6).fill(false),route:2,region:2,
      answers:Object.fromEntries(keys.flat().map(k=>[k,'']))};
  }
  const index=(x,count)=>Number.isInteger(x)&&x>=0&&x<count;
  function parse(raw){
    if(typeof raw!=='string'||raw.length>131072)throw Error('size');
    const d=JSON.parse(raw),clean=initial();
    if(!d||d.type!==clean.type||d.version!==3||!index(d.n-1,6)||typeof d.n!=='number'||!index(d.s,order[d.n-1].length)||
      !index(d.route,3)||!index(d.region,3)||!Array.isArray(d.steps)||!Array.isArray(d.reached)||
      d.reached.length!==6||d.steps.length!==6||d.steps.some((v,i)=>v!==-1&&!index(v,order[i].length))||
      d.reached.some(v=>typeof v!=='boolean')||!d.answers)throw Error('format');
    clean.firstLesson=base.parse(JSON.stringify({...base.initial(),firstLesson:d.firstLesson})).firstLesson;
    for(const k of ['n','s','steps','reached','route','region'])clean[k]=d[k];
    for(const k of keys.flat()){
      const value=d.answers[k];
      if(typeof value!=='string'||value.length>420||(k==='thought43'&&!['','0','1','2'].includes(value)))throw Error(k);
      clean.answers[k]=value;
    }
    return clean;
  }
  function status(d,i){
    if(!i)return base.status(d,i);
    if(d.steps[i]<0)return '未開始';
    return d.reached[i]&&keys[i].every(k=>k==='calc41'||d.answers[k].trim())?'完了':'学習途中';
  }
  return {initial,parse,status,order};
})();
if(typeof module!=='undefined')module.exports=WorkshopState;

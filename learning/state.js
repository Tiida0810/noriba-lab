'use strict';
// The file contains only answers and selections. No DOM, photos or device key.
const Grade6State = (() => {
  const type = 'noriba.nakama.grade6.2036', version = 1;
  const initial = () => ({
    type, version, n:1, s:0, scale:1, radius:300, mark:0, choice:[0,0,1,0,1,0,3],
    notes:Array.from({length:6},()=>['','','','','']), picked:0, proof:3, policy:0,
    group:4, guess:-1, steps:Array(6).fill(-1), reached:Array(6).fill(false)
  });
  const valid = (k,min,max)=>Number.isInteger(k)&&k>=min&&k<=max;
  const list = (v,len,fn)=>Array.isArray(v)&&v.length===len&&Array.from(v).every(fn);
  function parse(raw){
    if(typeof raw!=='string'||raw.length>32768)throw Error('size');
    const x=JSON.parse(raw);
    if(!x||x.type!==type||x.version!==version||!valid(x.n,1,6)||!valid(x.s,0,3)||
       ![1,1.75].includes(x.scale)||![200,300,500].includes(x.radius)||
       !valid(x.mark,0,1)||!valid(x.picked,0,5)||!valid(x.proof,2,5)||!valid(x.policy,0,2)||
       !valid(x.group,2,4)||!valid(x.guess,-1,2)||!list(x.reached,6,b=>typeof b==='boolean')||!list(x.steps,6,a=>valid(a,-1,3))||
       !list(x.choice,7,(a,i)=>valid(a,0,[0,1,2,2,2,2,3][i]))||
       !list(x.notes,6,(a,i)=>list(a,5,(v,j)=>typeof v==='string'&&v.length<=(i===5?[56,72,58,52,58][j]:j<3?74:0))))throw Error('format');
    const o=initial();
    for(const k of Object.keys(o))o[k]=x[k];
    return o;
  }
  function status(record,i){
    if(record.steps[i]===-1)return '未開始';
    const required=i===5?[0,1,2,4]:[0,1,2];
    return record.reached[i]&&required.every(j=>record.notes[i][j].trim())?'完了':'学習途中';
  }
  return {initial,parse,status};
})();
if(typeof module!=='undefined')module.exports=Grade6State;

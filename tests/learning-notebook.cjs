'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{initial,parse,status}=require('../learning/state.js');
test('save and resume all six lessons with independent notes and choices',()=>{
 const r=initial();r.notes[1][2]='「根拠」\n<test>';r.choice[3]=2;r.group=2;r.n=3;r.s=2;r.steps[2]=2;
 assert.deepEqual(parse(JSON.stringify(r)),r);assert.equal(status(r,0),'未開始');assert.equal(status(r,2),'学習途中');
 r.notes[2]=['a','b','c','',''];r.reached[2]=true;assert.equal(status(r,2),'完了');
 assert.equal(initial().notes[1][2],'');
});
test('invalid records cannot select nonexistent places, invalid steps or oversized answers',()=>{
 for(const change of [{version:0},{type:'other'},{n:9},{s:-1},{radius:400},{picked:8},{proof:1},{notes:[]},{group:'3'},{choice:[0,0,1,5,1,0,3]},{reached:null},{steps:['x']}])assert.throws(()=>parse(JSON.stringify({...initial(),...change})));
 const r=initial();r.notes[2][1]='字'.repeat(75);assert.throws(()=>parse(JSON.stringify(r)));
 assert.throws(()=>parse('bad'));
});
test('last proposal requires the revision and retains optional question',()=>{
 const r=initial();r.steps[5]=3;r.reached[5]=true;r.notes[5]=['案','理由','検証','',''];
 assert.equal(status(r,5),'学習途中');r.notes[5][4]='変更';assert.equal(status(r,5),'完了');
});

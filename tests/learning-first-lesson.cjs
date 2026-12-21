'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{initial,parse,status}=require('../learning/state.js');
test('first lesson stores all five trips and six answers independently',()=>{
 const d=initial();d.steps[0]=3;d.reached[0]=true;d.firstLesson.trips=[{place:'学校',mode:'歩いて'},{place:'図書館',mode:'電車と徒歩'},{place:'スーパー',mode:'自転車'},{place:'公園',mode:'徒歩'},{place:'駅',mode:'バス'}];d.firstLesson.selected=1;
 for(const k of ['returnWay','observation','rainWay','rainReason','difficulty','idea'])d.firstLesson[k]=k+' <>&"\n回答';
 assert.equal(status(d,0),'完了');assert.deepEqual(parse(JSON.stringify(d)),d);d.firstLesson.selected=-1;assert.equal(status(d,0),'学習途中');assert.equal(initial().firstLesson.trips[0].place,'');
});
test('legacy files retain every original answer without repurposing answers',()=>{
 const old=initial();delete old.firstLesson;old.version=1;old.notes[0]=['未来','写真','問い','',''];old.notes[4][1]='提案';old.n=5;old.s=2;
 const current=parse(JSON.stringify(old));assert.equal(current.version,2);assert.deepEqual(current.notes,old.notes);assert.equal(current.n,5);assert.equal(current.firstLesson.selected,-1);
 assert.deepEqual(parse(JSON.stringify(current)),current);
});
test('new record validates missing fields, selection, types and lengths',()=>{
 for(const change of [{trips:[]},{selected:5},{selected:'0'},{rainWay:'a'.repeat(101)},{idea:null}]){const d=initial();Object.assign(d.firstLesson,change);assert.throws(()=>parse(JSON.stringify(d)))}
 const d=initial();d.firstLesson.trips[0].place='x'.repeat(81);assert.throws(()=>parse(JSON.stringify(d)));
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const state=require('../learning/workshop-state.js');
const activities=require('../learning/activities.js');
const legacy=require('../learning/state.js');
const roundtrip=d=>state.parse(JSON.stringify(d));
test('26 classroom screens and two linked activities',()=>{
  assert.deepEqual(state.order.map(r=>r.length),[4,4,4,5,5,4]);
  assert.equal(new Set(state.order.flat()).size,26);
  assert.deepEqual(state.order[3].slice(-2),['plan','investigate']);
  assert.deepEqual(state.order[4].slice(2,4),['shareIssues','shareIdeas']);
  for(const id of state.order.slice(1).flat())assert.ok(activities[id].label);
});
test('new notebook preserves progress and does not assign previous answers to new questions',()=>{
  assert.throws(()=>roundtrip(legacy.initial()));
  const d=state.initial();
  d.n=4;d.s=d.steps[3]=4;d.reached[3]=true;
  assert.equal(state.status(d,3),'学習途中');
  for(const k in d.answers)d.answers[k]=k==='thought43'?'2':'テスト';
  d.answers.calc41='';
  assert.equal(state.status(d,3),'完了');
  assert.deepEqual(roundtrip(d),d);
  for(const bad of [{s:5},{n:1},{region:3},{route:-1},{answers:{...d.answers,thought43:'3'}},{answers:{...d.answers,reflection:'あ'.repeat(421)}}])
    assert.throws(()=>roundtrip({...d,...bad}));
});

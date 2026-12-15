const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/../landmark-guide.js', 'utf8');
const bundle = JSON.parse(fs.readFileSync(__dirname + '/../public-data/udc2026.json', 'utf8'));
const copy = value => JSON.parse(JSON.stringify(value));
function harness(fetcher) {
  let calls = 0;
  const timers = new Set();
  const context = { URL, AbortController, TextEncoder,
    location: { protocol: 'https:', href: 'https://tiida0810.github.io/noriba-lab/' },
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: id => { timers.delete(id); clearTimeout(id); },
    fetch: async (...args) => { calls++; return fetcher ? fetcher(...args) : response(bundle); }
  };
  vm.runInNewContext(source, context);
  return { guide: context.LandmarkGuide, calls: () => calls, timers: () => timers.size };
}
function response(value, status = 200) {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => typeof value === 'string' ? value : JSON.stringify(value) };
}
function work() {
  return { schemaVersion: 13, municipalityKey: 'nakama', selectedScenario: 2,
    scenarios: ['A', 'B', 'C'].map(id => ({ id, label: '保存済み仮配置', activeStopIds: ['NZ001'], customStops: [] })),
    parameters: { uphillWeight: 10 }, learningRecord: { keep: true }, decisionNote: { keep: true }, recordKinds: ['learning'],
    countPlanning: { keep: true }, expansionWork: { workflow: { keep: true }, map: { keep: true } },
    accessPolicy: { coverage: 'declared_complete', coverageFingerprint: 'old' }, accessPolicyPending: true, accessDraft: { keep: true }
  };
}

test('guide and workspace share one validated request, then reuse the successful bundle', async () => {
  let release;
  const h = harness(() => new Promise(resolve => { release = resolve; }));
  const first = h.guide.loadComparisonData(), second = h.guide.loadComparisonData({ refresh: true });
  assert.equal(first, second);
  assert.equal(h.calls(), 1);
  release(response(bundle));
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b);
  assert.equal(a.stops.length, 213);
  assert.equal((await h.guide.loadComparisonData()).stops.length, 213);
  assert.equal(h.calls(), 1);
  assert.equal(h.timers(), 0);
});

test('HTTP failure rejects every waiting initializer and a subsequent call retries', async () => {
  let attempt = 0;
  const h = harness(() => response(bundle, ++attempt === 1 ? 503 : 200));
  const first = h.guide.loadComparisonData(), second = h.guide.loadComparisonData();
  const outcomes = await Promise.allSettled([first, second]);
  assert.equal(outcomes[0].status, 'rejected');
  assert.equal(outcomes[1].status, 'rejected');
  assert.match(outcomes[0].reason.message, /503/);
  assert.equal(h.calls(), 1);
  assert.equal(h.timers(), 0);
  const created = await h.guide.createInitialComparisonWork(work());
  assert.equal(h.calls(), 2);
  assert.equal(created.scenarios[0].customStops.length, 213);
  assert.equal(h.timers(), 0);
});

test('invalid JSON and invalid records fail before an initial comparison can be returned', async () => {
  const malformed = harness(() => response('{invalid'));
  await assert.rejects(malformed.guide.createInitialComparisonWork(work()));
  assert.equal(malformed.timers(), 0);
  const duplicate = copy(bundle); duplicate.stops[1].id = duplicate.stops[0].id;
  const invalid = harness(() => response(duplicate));
  await assert.rejects(invalid.guide.createInitialComparisonWork(work()), /番号・名称/);
  assert.equal(invalid.timers(), 0);
});

test('new work requires all 213 valid public positions, while explicit partial comparison stays supported', async () => {
  const h = harness();
  for (const kind of ['missing', 'no-coordinate', 'excluded', 'wrong-total']) {
    const changed = copy(bundle);
    if (kind === 'missing') changed.stops.pop();
    if (kind === 'no-coordinate') { changed.stops[0].lat = null; changed.stops[0].lon = null; }
    if (kind === 'excluded') changed.stops[0].excludeFromNearby = true;
    if (kind === 'wrong-total') changed.totalPlanned = 214;
    assert.throws(() => h.guide.initialComparisonScenarios(changed), /213地点/);
    if (kind !== 'wrong-total') assert.equal(h.guide.comparisonWork(work(), changed).scenarios[0].customStops.length, 212);
    const loading = harness(() => response(changed));
    await assert.rejects(loading.guide.createInitialComparisonWork(work()), /213地点/);
  }
});

test('initial plans preserve every original coordinate, registered endpoint height and independent A/B/C edits', async () => {
  const h = harness(), originalBundle = JSON.stringify(bundle), before = work(), originalWork = JSON.stringify(before);
  const result = await h.guide.createInitialComparisonWork(before);
  assert.equal(JSON.stringify(before), originalWork, 'initial construction must not overwrite saved work');
  assert.equal(JSON.stringify(bundle), originalBundle);
  assert.equal(result.parameters.uphillWeight, 0);
  assert.equal(result.selectedScenario, 0);
  assert.equal(result.learningRecord, null);
  assert.equal(result.decisionNote, null);
  assert.deepEqual(copy(result.expansionWork.map), { keep: true });
  for (const plan of result.scenarios) {
    assert.deepEqual(copy(plan.activeStopIds), []);
    assert.equal(plan.customStops.length, 213);
    assert.equal(new Set(plan.customStops.map(p => p.id)).size, 213);
    for (const stop of bundle.stops) {
      const point = plan.customStops.find(p => p.fieldRegistryLink.mpId === stop.id);
      assert.ok(point, stop.id);
      assert.equal(point.lat, stop.lat);
      assert.equal(point.lon, stop.lon);
      assert.equal(point.z, stop.elevationM ?? null);
      assert.equal(point.projectionOffsetM, null);
      assert.equal(point.source, 'field_registry_coordinate');
      assert.deepEqual(copy(point.originalCoordinate), { lat: stop.lat, lon: stop.lon });
    }
  }
  const mp513 = result.scenarios[0].customStops.find(p => p.fieldRegistryLink.mpId === '513');
  assert.ok(mp513);
  assert.match(mp513.name, /MP 513/);
  result.scenarios[1].customStops[0].active = false;
  result.scenarios[1].customStops[0].originalCoordinate.lat = 0;
  assert.equal(result.scenarios[0].customStops[0].active, true);
  assert.notEqual(result.scenarios[0].customStops[0].originalCoordinate.lat, 0);
  assert.equal(JSON.stringify(before), originalWork);
});

test('a requested refresh never silently returns a previously cached success when fetching fails', async () => {
  let failure = false;
  const h = harness(() => response(bundle, failure ? 500 : 200));
  await h.guide.loadComparisonData();
  failure = true;
  await assert.rejects(h.guide.loadComparisonData({ refresh: true }), /500/);
  assert.equal(h.calls(), 2);
  await assert.rejects(h.guide.createInitialComparisonWork(work()), /500/);
  assert.equal(h.calls(), 3, 'failed explicit refresh invalidates the old cache');
  assert.equal(h.timers(), 0);
});

'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const P = require('../public-field-export.js'), C = require('../field/mp-field-registry.js');
const BASE = 'https://tiida0810.github.io/noriba-lab/';
const source = JSON.parse(fs.readFileSync(path.join(__dirname, '../public-data/udc2026.json'), 'utf8'));
const image = extra => 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, ...Buffer.from(extra || 'photo')]).toString('base64');
const fixture = () => ({ schemaVersion: 1, sourceNote: '公開資料', stops: [{ id: '220', name: '中鶴団地', lat: 33.8, lon: 130.7, coordinateBasis: '地図画面の中心', positionStatus: '資料と照合', acquiredAt: '2026-12-01提出分', photoDate: '', photos: [{ url: 'public-data/photos/220.jpg', caption: '周辺写真', photographedAt: '' }, { url: 'public-data/photos/220-02.jpg', caption: '標柱写真', photographedAt: '' }], videos: [{ url: 'https://youtu.be/abcdefghijk', title: '公開動画' }] }] });
const options = overrides => ({ baseURL: BASE, registry: C, loadPhoto: async photo => image(photo.url), ...overrides });
const response = (body, extra = {}) => ({ ok: true, status: 200, redirected: false, url: BASE + 'public-data/udc2026.json', headers: new Headers(), arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer, ...extra });
const env = fetch => ({ fetch, setTimeout, clearTimeout });

test('公開登録213地点・427写真・426件の動画リンクを変えずに読み取り、MP220の3枚も保つ', async () => {
  const before = JSON.stringify(source), validated = P.validateCatalog(source, { baseURL: BASE });
  assert.deepEqual(P.catalogSummary(validated), { records: 213, photos: 427, videoStops: 213, videos: 426 });
  assert.equal(validated.stops.find(s => s.id === '220').photos.length, 3);
  const seen = [], result = await P.prepareWorkspace(source, options({ onProgress: (done, total) => seen.push([done, total]) }));
  assert.equal(result.workspace.records.length, 213);
  assert.equal(result.workspace.records.reduce((n, r) => n + (r.photo ? 1 : 0) + r.additionalPhotos.length, 0), 427);
  assert.equal(result.workspace.records.filter(r => r.video).length, 213);
  assert.deepEqual(seen.at(-1), [427, 427]);
  assert.equal(JSON.stringify(source), before);
});

test('追加29MPを写真付きHTML向け台帳へ変換し、429の再確認後に古い相違表示を出さない',async()=>{
  const raw={...source,stops:source.stops.filter(stop=>Number(stop.id)>=401&&Number(stop.id)<=429)},result=await P.prepareWorkspace(raw,options());
  assert.equal(result.workspace.records.length,29);assert.equal(result.workspace.records.reduce((count,row)=>count+(row.photo?1:0)+row.additionalPhotos.length,0),58);
  for(const row of result.workspace.records){assert.ok(row.video);assert.ok(row.notes.includes("地域別動画"));assert.equal(row.observedAt,'');assert.equal(row.locationReviewRequired,false);}
  const note=raw.stops.find(stop=>stop.id==='429').positionNote,last=result.workspace.records.find(row=>row.mpId==='429'),previous=result.workspace.records.find(row=>row.mpId==='428');
  assert.equal(note,undefined);assert.doesNotMatch(last.notes+previous.notes,/位置相違|未収録/);
  assert.equal(last.lat,raw.stops.find(stop=>stop.id==='429').lat);assert.equal(last.lon,raw.stops.find(stop=>stop.id==='429').lon);
});

test('別MP写真・外部写真・資格情報・query・hash・不正動画は途中で省略せず拒否する', () => {
  for (const url of ['public-data/photos/221.jpg', 'https://example.com/public-data/photos/220.jpg', 'public-data/photos/220.jpg?x=1', 'public-data/photos/220.jpg#x', 'public-data/photos/220-01.jpg', 'public-data/photos/../220.jpg', 'https://user:pass@tiida0810.github.io/noriba-lab/public-data/photos/220.jpg', 'data:image/png;base64,AAAA', 'public-data/photos/220.svg']) {
    const raw = fixture(); raw.stops[0].photos[0].url = url; assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /写真/);
  }
  for (const url of ['javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=abcdefghijk', 'https://youtu.be/short', 'https://www.youtube.com/redirect?v=abcdefghijk']) {
    const raw = fixture(); raw.stops[0].videos[0].url = url; assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }));
  }
});

test('MP重複・写真重複・座標異常・撮影日異常・過大一覧を拒否する', () => {
  assert.throws(() => P.validateCatalog({ schemaVersion: 1, stops: [] }, { baseURL: BASE }), /地点がありません/);
  let raw = fixture(); raw.stops.push(structuredClone(raw.stops[0])); assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /番号/);
  raw = fixture(); raw.stops[0].photos.push(raw.stops[0].photos[0]); assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /重複/);
  raw = fixture(); raw.stops[0].lat = 99; assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /位置/);
  raw = fixture(); raw.stops[0].photoDate = '2026-02-30'; assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /撮影日/);
  raw = fixture(); raw.extra = 'x'.repeat(P.LIMITS.catalogBytes); assert.throws(() => P.validateCatalog(raw, { baseURL: BASE }), /2MiB/);
});

test('キャプション・座標根拠・未知の撮影日・複数写真を保持し、台帳更新処理を呼ばない', async () => {
  const raw = fixture(), before = JSON.stringify(raw), registry = { validateWorkspace: C.validateWorkspace, upsert() { throw Error('書き込み禁止'); }, empty() { throw Error('既存台帳を開かない'); } };
  const result = await P.prepareWorkspace(raw, options({ registry })), record = result.workspace.records[0];
  assert.equal(record.mpId, '220'); assert.equal(record.photo.name, '周辺写真'); assert.equal(record.additionalPhotos[0].name, '標柱写真');
  assert.equal(record.lat, 33.8); assert.equal(record.lon, 130.7); assert.equal(record.coordinateBasis, '地図画面の中心'); assert.equal(record.observedAt, '');
  assert.match(record.notes, /2026-12-01提出分/); assert.match(record.photo.processingNote, /原本は変更/); assert.equal(record.video.url, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(JSON.stringify(raw), before);
});

test('位置未再確認や比較候補の除外がある資料は、その注意を案内へ残す', async () => {
  for (const flag of ['locationReviewRequired', 'excludeFromNearby']) { const raw = fixture(); raw.stops[0][flag] = true; const result = await P.prepareWorkspace(raw, options()), record = result.workspace.records[0]; assert.equal(record.locationReviewRequired, true); assert.equal(record.confirmation, 'unconfirmed'); assert.match(record.notes, /位置の再確認/); }
});

test('中断済み・作成途中の中断ではHTMLを作らない', async () => {
  const controller = new AbortController(); controller.abort(); let called = 0;
  await assert.rejects(P.build(fixture(), options({ signal: controller.signal, loadPhoto: async () => { called++; return image(); }, builder: { build() { throw Error('呼ばれてはいけない'); } } })), { name: 'AbortError' }); assert.equal(called, 0);
  const during = new AbortController(); let built = 0;
  await assert.rejects(P.build(fixture(), options({ signal: during.signal, onProgress: () => during.abort(), builder: { build() { built++; } } })), { name: 'AbortError' }); assert.equal(built, 0);
});

test('一枚でも取得失敗・過大データ・外部URLなら部分成功で保存しない', async () => {
  let built = 0; const builder = { build() { built++; return { html: 'bad' }; } };
  await assert.rejects(P.build(fixture(), options({ loadPhoto: async photo => { if (photo.url.includes('-02')) throw Error('404'); return image(); }, builder })), /MP220.*404/);
  await assert.rejects(P.build(fixture(), options({ loadPhoto: async () => image('x'.repeat(P.LIMITS.embeddedPhotoBytes)), builder })), /容量/);
  await assert.rejects(P.build(fixture(), options({ loadPhoto: async () => 'https://example.com/p.jpg', builder })), /写真/);
  assert.equal(built, 0);
});

test('公開一覧の取得は認証情報なし・redirect拒否・容量制限・HTTP失敗を確認する', async () => {
  let requestOptions;
  const value = await P.loadCatalog({ baseURL: BASE, environment: env(async (url, opts) => { assert.equal(url, BASE + 'public-data/udc2026.json'); requestOptions = opts; return response(fixture()); }) });
  assert.equal(value.stops.length, 1); assert.equal(requestOptions.credentials, 'omit'); assert.equal(requestOptions.redirect, 'error');
  await assert.rejects(P.loadCatalog({ baseURL: BASE, environment: env(async () => response(fixture(), { ok: false })) }), /取得/);
  await assert.rejects(P.loadCatalog({ baseURL: BASE, environment: env(async () => response(fixture(), { url: 'https://example.com/x.json' })) }), /取得/);
  await assert.rejects(P.loadCatalog({ baseURL: BASE, environment: env(async () => response(fixture(), { headers: new Headers({ 'content-length': String(P.LIMITS.catalogBytes + 1) }) })) }), /容量/);
  for (const declared of ['-1', '0', 'invalid', '1.5', '9007199254740992']) await assert.rejects(P.loadCatalog({ baseURL: BASE, environment: env(async () => response(fixture(), { headers: new Headers({ 'content-length': declared }) })) }), /容量/);
  for (const fields of [{ status: 201 }, { redirected: true }]) await assert.rejects(P.loadCatalog({ baseURL: BASE, environment: env(async () => response(fixture(), fields)) }), /取得/);
});

test('写真のMIME・署名不一致を拒否し、JPEG縮小は1280px・120KiB以下の派生だけ作る', async () => {
  const original = new Uint8Array([255, 216, 255, 225, 0, 0, 0, 0, 0, 0, 0, 0]); const before = [...original]; let closed = 0, canvas, qualities = [];
  const environment = { ...env(async url => ({ ok: true, status: 200, url, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => original.buffer })), createImageBitmap: async () => ({ width: 4000, height: 3000, close() { closed++; } }), document: { createElement() { canvas = { getContext() { return { fillRect() {}, drawImage() {} }; }, toDataURL(type, quality) { assert.equal(type, 'image/jpeg'); qualities.push(quality); return image('x'.repeat(quality > .7 ? 150000 : 50000)); } }; return canvas; } } };
  const value = await P.loadPhoto(BASE + 'public-data/photos/220.jpg', { environment, maxBytes: P.LIMITS.embeddedPhotoBytes });
  assert.equal(canvas.width, 1280); assert.equal(canvas.height, 960); assert(P.embeddedBytes(value) <= P.LIMITS.embeddedPhotoBytes); assert.deepEqual(qualities, [.8, .68]); assert.equal(closed, 1); assert.deepEqual([...original], before);
  assert.throws(() => P.imageKind(new TextEncoder().encode('<svg>')), /JPEG/);
  environment.fetch = async url => ({ ok: true, status: 200, url, headers: new Headers({ 'content-type': 'image/png' }), arrayBuffer: async () => original.buffer });
  await assert.rejects(P.loadPhoto(BASE + 'public-data/photos/220.jpg', { environment }), /一致/);
});

test('生成器には読取専用の公開資料だけ渡し、写真同梱数とHTML容量を検査する', async () => {
  let received;
  const result = await P.build(fixture(), options({ builder: { build(work, settings) { received = work; assert.equal(settings.initialOnline, false); assert.match(settings.scopeLabel, /公開案内/); return { html: '<html>ready</html>', summary: { records: work.records.length } }; } } }));
  assert.equal(received.records.length, 1); assert.equal(result.sourceSummary.photos, 2); assert.equal(result.html, '<html>ready</html>');
  assert(P.photoBudget(427) <= 120 * 1024); assert(P.photoBudget(1000) < 120 * 1024); assert.throws(() => P.photoBudget(100000), /多すぎ/);
});

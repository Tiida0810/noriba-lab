'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
global.MPFieldRegistry = require('../field/mp-field-registry.js');
const Loader = require('../field/waiting-photo-loader.js'), Model = require('../field/waiting-area-model.js');
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yOWQAAAAASUVORK5CYII=';
const png = Buffer.from(pixel.split(',')[1], 'base64');
const baseURL = 'https://example.test/noriba-lab/field/waiting.html';
const publicURL = 'https://example.test/noriba-lab/public-data/photos/641.png';
const clone = value => JSON.parse(JSON.stringify(value));
const model = Model;
function imageType({ width = 1, height = 1, error = false, pending = false } = {}) {
  const images = [];
  class Image {
    constructor() { this.naturalWidth = width; this.naturalHeight = height; images.push(this); }
    set src(value) { this.value = value; if (value && !pending) queueMicrotask(() => { const callback = error ? this.onerror : this.onload; if (callback) callback(); }); }
    get src() { return this.value; }
  }
  return { Image, images };
}
function deps(extra = {}) {
  return { model, baseURL, Image: imageType().Image, readDataURL: async blob => 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64'), ...extra };
}
function local(extra = {}) { return { stopId: '641', url: pixel, name: '既存写真.png', sourceLabel: '端末台帳', photoDate: '', ...extra }; }
function published(extra = {}) { return { stopId: '641', url: '../public-data/photos/641.png', name: '641.png', sourceLabel: '公開写真', photoDate: '', ...extra }; }
function response(bytes = png, headers = {}) { return new Response(bytes, { status: 200, headers: { 'content-type': 'image/png', ...headers } }); }
function fakeTimers() { let callback, cleared = 0; return { setTimeout(fn, ms) { assert.equal(ms, 15000); callback = fn; return 7; }, clearTimeout(id) { assert.equal(id, 7); cleared++; }, fire() { callback(); }, cleared: () => cleared }; }

test('existing data URLs retain bytes, capture metadata and dates without fetch or JPEG conversion', async () => {
  const candidate = local({ photoDate: '2026-11-29', media: { url: pixel, name: '元写真.png', mime: 'image/png', capturePosition: { lat: 33.81, lon: 130.73, observedAt: '2026-11-29', basis: '元の記録' }, processingNote: '元処理の記録', waitingArea: { polygon: [1, 2, 3] } } });
  const before = clone(candidate);
  const result = await Loader.prepare(candidate, deps({ fetch: () => { throw Error('通信してはいけない'); }, readDataURL: () => { throw Error('再変換してはいけない'); } }));
  assert.equal(result.media.url, pixel); assert.equal(result.media.mime, 'image/png'); assert.equal(result.media.name, '元写真.png');
  assert.equal(result.photoDate, '2026-11-29'); assert.deepEqual(result.media.capturePosition, candidate.media.capturePosition);
  assert.equal(result.media.processingNote, '元処理の記録'); assert.equal(result.media.waitingArea, undefined);
  assert.deepEqual(candidate, before); result.media.capturePosition.lat = 0; assert.equal(candidate.media.capturePosition.lat, 33.81);
});

test('public photos use the app root, omit credentials, reject redirects and preserve response bytes', async () => {
  let requests = 0;
  const result = await Loader.prepare(published(), deps({ fetch: async (url, options) => {
    requests++; assert.equal(url, publicURL); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); assert.ok(options.signal instanceof AbortSignal); return response(png, { 'content-length': String(png.length) });
  } }));
  assert.equal(requests, 1); assert.equal(result.media.url, pixel); assert.equal(result.width, 1); assert.equal(result.height, 1);
});

test('same-origin absolute public paths are accepted, but external, other-MP and non-public paths never fetch', async () => {
  const options = deps({ fetch: async () => response() });
  assert.equal((await Loader.prepare(published({ url: publicURL }), options)).media.url, pixel);
  const forbidden = ['https://evil.test/noriba-lab/public-data/photos/641.png', '../public-data/photos/513.png', '../private/641.png', '/public-data/photos/641.png', '../public-data/photos/641.png?x=1', '../public-data/photos/641.png#x', '../public-data/photos/%36%34%31.png', 'https://user:pass@example.test/noriba-lab/public-data/photos/641.png', '../public-data/photos/641.svg', 'file:///641.png'];
  for (const url of forbidden) await assert.rejects(Loader.prepare(published({ url }), deps({ fetch: () => { assert.fail('unsafe URL fetched: ' + url); } })), /公開写真|URL/);
});

test('MP109 accepts its representative and numbered additional photo but rejects another MP or unsafe suffix', async () => {
  const requests=[];
  for(const name of ['109.jpg','109-02.jpg','109-03.webp']) {
    const result=await Loader.prepare(published({stopId:'109',url:'../public-data/photos/'+name}),deps({fetch:async url=>{requests.push(url);return response();}}));
    assert.equal(result.media.url,pixel);
  }
  assert.equal(requests.length,3);
  for(const name of ['110-02.jpg','109-a.jpg','109-.jpg','109-02.jpg?x=1','109-02.jpg#fragment','109-02/../110.jpg','%31%30%39-02.jpg'])await assert.rejects(Loader.prepare(published({stopId:'109',url:'../public-data/photos/'+name}),deps({fetch:()=>assert.fail('unsafe photo fetched')})),/公開写真/);
});

test('mismatched media and candidate URLs, invalid identity and invalid dates fail before reading', async () => {
  const options = deps({ fetch: () => { assert.fail('invalid selection fetched'); } });
  for (const candidate of [local({ stopId: '../641' }), local({ media: { url: 'different' } }), local({ photoDate: '2026-02-30' }), local({ photoDate: '2026-11-30T00:00:00Z' })]) await assert.rejects(Loader.prepare(candidate, options));
});

test('malformed data URLs and format signatures fail before image decode', async () => {
  class NeverImage { constructor() { assert.fail('invalid image decoded'); } }
  for (const url of ['data:text/html;base64,PGgxPg==', pixel.replace('image/png', 'image/jpeg'), 'data:image/png;base64,YWJjZA==']) await assert.rejects(Loader.prepare(local({ url }), deps({ Image: NeverImage })), /写真/);
});

test('image decode failure and oversized dimensions do not alter the source record or metadata', async () => {
  const candidate = local(), before = clone(candidate);
  await assert.rejects(Loader.prepare(candidate, deps({ Image: imageType({ error: true }).Image })), /開けません/);
  await assert.rejects(Loader.prepare(candidate, deps({ Image: imageType({ width: 4097 }).Image })), /サイズ/);
  assert.deepEqual(candidate, before);
});

test('source capture metadata is validated rather than accepted as arbitrary photo properties', async () => {
  const candidate = local({ media: { url: pixel, capturePosition: { lat: 95, lon: 130, observedAt: '', basis: '' } } });
  await assert.rejects(Loader.prepare(candidate, deps()), /緯度/);
  assert.equal(candidate.media.capturePosition.lat, 95);
});

test('known source-service aliases are preserved for PC round trips; other services are rejected', async () => {
  for (const sourceService of ['のるーとなかま', 'のるーと中間']) {
    const candidate = local({ media: { url: pixel, sourceService } });
    const result = await Loader.prepare(candidate, deps());
    assert.equal(result.media.sourceService, sourceService);
    assert.equal(candidate.media.sourceService, sourceService);
  }
  await assert.rejects(Loader.prepare(local({ media: { url: pixel, sourceService: '別の運行サービス' } }), deps()), /サービス/);
  assert.equal((await Loader.prepare(published(), deps({ fetch: async () => response() }))).media.sourceService, undefined);
});

test('HTTP failure, MIME mismatch and redirected responses reject before decoding', async () => {
  class NeverImage { constructor() { assert.fail('invalid response decoded'); } }
  const cases = [new Response('no', { status: 404 }), new Response('not an image', { status: 200, headers: { 'content-type': 'text/html' } }), { ok: true, status: 200, redirected: true }, { ok: true, status: 200, url: 'https://elsewhere.test/641.png' }];
  for (const result of cases) await assert.rejects(Loader.prepare(published(), deps({ Image: NeverImage, fetch: async () => result })), /公開写真/);
});

test('declared oversized, invalid or empty response lengths reject before reading the body', async () => {
  for (const length of [String(model.MAX_BYTES), 'NaN', '-1', '0']) {
    const result = { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/png', 'content-length': length }), arrayBuffer: () => { assert.fail('rejected body was read'); } };
    await assert.rejects(Loader.prepare(published(), deps({ fetch: async () => result })), /サイズ/);
  }
});

test('actual streamed bytes are bounded even when content-length is absent or falsely small', async () => {
  const tiny = { ...model, MAX_BYTES: 140 };
  for (const declared of [null, '1']) {
    let cancelled = 0, reads = 0;
    const result = { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/png', ...(declared ? { 'content-length': declared } : {}) }), body: { getReader: () => ({ read: async () => { reads++; return { done: false, value: new Uint8Array(100) }; }, cancel: () => { cancelled++; }, releaseLock() {} }) } };
    await assert.rejects(Loader.prepare(published(), deps({ model: tiny, fetch: async () => result })), /サイズ/);
    assert.equal(reads, 1); assert.equal(cancelled, 1);
  }
});

test('body without a stream is still size checked, and signatures must match the response MIME', async () => {
  const bytes = Uint8Array.from(png);
  const result = { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => bytes.buffer };
  await assert.rejects(Loader.prepare(published(), deps({ fetch: async () => result })), /形式/);
  const tiny = { ...model, MAX_BYTES: 140 };
  await assert.rejects(Loader.prepare(published(), deps({ model: tiny, fetch: async () => ({ ...result, arrayBuffer: async () => new ArrayBuffer(100) }) })), /サイズ/);
});

test('a 15-second fetch timeout aborts the request and cleans up its timer', async () => {
  const timers = fakeTimers(); let signal;
  const pending = Loader.prepare(published(), deps({ ...timers, fetch: (_, options) => { signal = options.signal; return new Promise(() => {}); } }));
  assert.equal(signal.aborted, false); timers.fire(); await assert.rejects(pending, /15秒/); assert.equal(signal.aborted, true); assert.equal(timers.cleared(), 1);
});

test('image decode timeout clears the image source, and cancellation also works before fetch', async () => {
  const timers = fakeTimers(), images = imageType({ pending: true });
  const pending = Loader.prepare(local(), deps({ ...timers, Image: images.Image }));
  assert.equal(images.images[0].src, pixel); timers.fire(); await assert.rejects(pending, /15秒/); assert.equal(images.images[0].src, '');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(Loader.prepare(published(), deps({ signal: controller.signal, fetch: () => assert.fail('aborted operation fetched') })), /取り消し/);
});

test('an explicit abort during body reading cancels the reader and rejects without producing a photo', async () => {
  const controller = new AbortController(); let entered, cancelled = 0;
  const reading = new Promise(resolve => { entered = resolve; });
  const result = { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/png' }), body: { getReader: () => ({ read: () => { entered(); return new Promise(() => {}); }, cancel: () => { cancelled++; }, releaseLock() {} }) } };
  const pending = Loader.prepare(published(), deps({ signal: controller.signal, fetch: async () => result }));
  await reading; controller.abort(); await assert.rejects(pending, /取り消し/); assert.equal(cancelled, 1);
});

test('candidate mutation while decoding cannot replace the snapshotted photo or its metadata', async () => {
  const images = imageType({ pending: true }), candidate = local({ media: { url: pixel, name: '開始時の写真.png' }, photoDate: '2026-11-29' });
  const pending = Loader.prepare(candidate, deps({ Image: images.Image }));
  candidate.stopId = '513'; candidate.media.name = '途中の変更.jpg'; candidate.photoDate = '2026-11-30';
  images.images[0].onload(); const result = await pending;
  assert.equal(result.media.url, pixel); assert.equal(result.media.name, '開始時の写真.png'); assert.equal(result.photoDate, '2026-11-29');
});

(function (global) {
  'use strict';
  const TIMEOUT_MS = 15000;
  const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const clone = value => JSON.parse(JSON.stringify(value));

  function photoDate(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw Error('登録写真の撮影日を確認してください。');
    return value;
  }

  function publicURL(raw, stopId, baseURL) {
    let page, root, url;
    try { page = new URL(baseURL); root = new URL('../', page); url = new URL(raw, page); }
    catch (_) { throw Error('登録写真のURLを確認してください。'); }
    const prefix = root.pathname + 'public-data/photos/';
    const filename = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
    const match = /^(.*)\.(jpg|jpeg|png|webp)$/i.exec(filename);
    const sameStop = match && (match[1] === stopId || match[1].startsWith(stopId + '-') && /^[0-9]+$/.test(match[1].slice(stopId.length + 1)));
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== page.origin || url.username || url.password || url.search || url.hash || !sameStop) throw Error('このMPの公開写真だけを選んでください。別地点・外部サイトの写真は読み込めません。');
    return url.href;
  }

  async function prepare(candidate, options = {}) {
    const model = options.model || global.WaitingAreaModel;
    if (!model || typeof model.normalizePhoto !== 'function' || !Number.isSafeInteger(model.MAX_BYTES) || model.MAX_BYTES < 100) throw Error('登録写真を確認する部品を読み込めません。画面を開き直してください。');
    if (!candidate || typeof candidate !== 'object' || typeof candidate.stopId !== 'string' || !(options.stop?.regionKey ? candidate.stopId === options.stop.id && candidate.stopId.length <= 160 : /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(candidate.stopId)) || typeof candidate.url !== 'string' || !candidate.url || candidate.url !== candidate.url.trim()) throw Error('MPと登録写真を選び直してください。');
    if (candidate.media && candidate.media.url && candidate.media.url !== candidate.url) throw Error('登録写真の選択情報が一致しません。写真を選び直してください。');
    // Snapshot before the first await. A caller changing its candidate list cannot
    // change which bytes, MP or metadata this operation will return.
    const selected = clone(candidate), date = photoDate(selected.photoDate);
    const isData = selected.url.startsWith('data:');
    if (options.stop?.regionKey && !isData) throw Error('この地域では現地台帳に保存した写真データを選んでください。中間市の公開写真には接続しません。');
    const url = isData ? selected.url : publicURL(selected.url, selected.stopId, options.baseURL || (global.location && global.location.href));
    if (isData) model.normalizePhoto({ dataUrl: url, width: 1, height: 1 });
    const Controller = options.AbortController || global.AbortController;
    if (typeof Controller !== 'function') throw Error('このブラウザーでは写真の読込みを制御できません。');
    const controller = new Controller(), signal = controller.signal;
    const setTimer = options.setTimeout || global.setTimeout, clearTimer = options.clearTimeout || global.clearTimeout;
    let stopped = null, cancelReader = null, cancelImage = null, cancelFileReader = null, timer;
    const check = () => { if (stopped) throw stopped; };
    let rejectStopped;
    const interruption = new Promise((_, reject) => { rejectStopped = reject; });
    function stop(error) {
      if (stopped) return;
      stopped = error; controller.abort();
      for (const cancel of [cancelReader, cancelImage, cancelFileReader]) if (cancel) { try { cancel(); } catch (_) {} }
      rejectStopped(error);
    }
    const externalSignal = options.signal;
    if (externalSignal && (typeof externalSignal.addEventListener !== 'function' || typeof externalSignal.removeEventListener !== 'function')) throw Error('写真の読込設定を確認してください。');
    if (externalSignal && externalSignal.aborted) throw Error('写真の読込みを取り消しました。');
    const abort = () => stop(Error('写真の読込みを取り消しました。'));
    if (externalSignal) externalSignal.addEventListener('abort', abort, { once: true });

    function readDataURL(blob) {
      if (options.readDataURL) return options.readDataURL(blob, { signal });
      const Reader = options.FileReader || global.FileReader;
      if (typeof Reader !== 'function') throw Error('このブラウザーでは登録写真を読み込めません。');
      return new Promise((resolve, reject) => {
        const reader = new Reader();
        const cleanup = () => { reader.onload = reader.onerror = reader.onabort = null; cancelFileReader = null; };
        cancelFileReader = () => { cleanup(); try { reader.abort(); } catch (_) {} reject(stopped || Error('写真の読込みを取り消しました。')); };
        reader.onload = () => { const value = reader.result; cleanup(); resolve(value); };
        reader.onerror = () => { cleanup(); reject(Error('登録写真のデータを読み取れません。')); };
        reader.onabort = () => { cleanup(); reject(stopped || Error('写真の読込みを取り消しました。')); };
        reader.readAsDataURL(blob);
      });
    }

    async function fetchPhoto() {
      const fetcher = options.fetch || global.fetch, BlobType = options.Blob || global.Blob;
      if (typeof fetcher !== 'function' || typeof BlobType !== 'function') throw Error('このブラウザーでは公開写真を読み込めません。');
      const response = await fetcher(url, { credentials: 'omit', redirect: 'error', signal }); check();
      if (!response || !response.ok || response.status !== 200 || response.redirected || response.url && response.url !== url) throw Error('公開写真を取得できませんでした。元の写真と記録は変更していません。');
      const mime = String(response.headers && response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!MIMES.has(mime)) throw Error('公開写真の形式がJPEG・PNG・WebPではありません。');
      // The model bounds the complete data URL, so reserve its prefix and base64
      // expansion before accepting a response body.
      const maxBody = Math.floor((model.MAX_BYTES - ('data:' + mime + ';base64,').length) / 4) * 3;
      const declared = response.headers.get('content-length');
      if (declared !== null && declared !== undefined && (!/^\d+$/.test(declared) || !Number.isSafeInteger(Number(declared)) || Number(declared) < 1 || Number(declared) > maxBody)) throw Error('公開写真のサイズが保存できる上限を超えるか、正しくありません。');
      let blob;
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader(), chunks = []; let size = 0;
        cancelReader = () => { Promise.resolve(reader.cancel()).catch(() => {}); };
        try {
          while (true) {
            const part = await reader.read(); check();
            if (part.done) break;
            if (!(part.value instanceof Uint8Array)) throw Error('公開写真のデータを読み取れません。');
            size += part.value.byteLength;
            if (size > maxBody) throw Error('公開写真が保存できるサイズを超えています。');
            chunks.push(part.value);
          }
          if (!size) throw Error('公開写真のデータが空です。');
          blob = new BlobType(chunks, { type: mime });
        } catch (error) { cancelReader(); throw error; }
        finally { cancelReader = null; if (reader.releaseLock) reader.releaseLock(); }
      } else {
        const bytes = await response.arrayBuffer(); check();
        if (!bytes.byteLength || bytes.byteLength > maxBody) throw Error('公開写真のサイズを確認してください。');
        blob = new BlobType([bytes], { type: mime });
      }
      const result = await readDataURL(blob); check();
      if (typeof result !== 'string' || !result.startsWith('data:' + mime + ';base64,')) throw Error('公開写真の保存用データを確認できません。');
      return result;
    }

    function decode(dataUrl) {
      const ImageType = options.Image || global.Image;
      if (typeof ImageType !== 'function') throw Error('このブラウザーでは登録写真を表示できません。');
      return new Promise((resolve, reject) => {
        const image = new ImageType();
        const cleanup = () => { image.onload = image.onerror = null; cancelImage = null; };
        cancelImage = () => { cleanup(); try { image.src = ''; } catch (_) {} reject(stopped || Error('写真の読込みを取り消しました。')); };
        image.onload = () => { const width = image.naturalWidth, height = image.naturalHeight; cleanup(); resolve({ width, height }); };
        image.onerror = () => { cleanup(); reject(Error('登録写真を画像として開けません。写真を選び直してください。')); };
        image.src = dataUrl;
      });
    }

    async function load() {
      const dataUrl = isData ? url : await fetchPhoto(); check();
      model.normalizePhoto({ dataUrl, width: 1, height: 1 });
      const dimensions = await decode(dataUrl); check();
      const source = selected.media || {}, rawPhoto = { dataUrl, ...dimensions };
      for (const key of ['name', 'capturePosition', 'processingNote', 'sourceService']) if (source[key] !== undefined) rawPhoto[key] = clone(source[key]);
      if (rawPhoto.name === undefined && typeof selected.name === 'string') rawPhoto.name = selected.name;
      const photo = model.normalizePhoto(rawPhoto, options.stop), media = { url: photo.dataUrl, mime: photo.dataUrl.slice(5, photo.dataUrl.indexOf(';')) };
      for (const key of ['name', 'capturePosition', 'processingNote', 'sourceService']) if (photo[key] !== undefined) media[key] = clone(photo[key]);
      return { media, width: photo.width, height: photo.height, photoDate: date };
    }

    timer = setTimer(() => stop(Error('写真の読込みが15秒以内に完了しませんでした。通信状況を確認し、もう一度選んでください。')), TIMEOUT_MS);
    try { return await Promise.race([load(), interruption]); }
    finally { clearTimer(timer); if (externalSignal) externalSignal.removeEventListener('abort', abort); }
  }

  const api = Object.freeze({ TIMEOUT_MS, prepare });
  global.WaitingPhotoLoader = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

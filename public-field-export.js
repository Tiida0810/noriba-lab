(function (global) {
  'use strict';
  const LIMITS = Object.freeze({ catalogBytes: 2 * 1024 * 1024, photoBytes: 12 * 1024 * 1024, embeddedPhotoBytes: 120 * 1024, workspaceBytes: 80 * 1024 * 1024, htmlBytes: 128 * 1024 * 1024, maxSide: 1280, requestMs: 20000 });
  const PHOTO_NOTE = 'HTML用に縮小して同梱した写真です。原本は変更していません。';
  const clone = value => JSON.parse(JSON.stringify(value));
  const bytes = value => new TextEncoder().encode(value).byteLength;
  const abortError = () => { const e = new Error('HTMLの作成を取り消しました。'); e.name = 'AbortError'; return e; };
  function checkAbort(signal) { if (signal && signal.aborted) throw abortError(); }
  function text(value, label, max, required = false) {
    if (value == null && !required) return '';
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) || required && !value.trim()) throw Error(label + 'を確認してください。');
    return value;
  }
  function validDay(value) {
    if (!value) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw Error('公開資料の撮影日を確認してください。');
    return value;
  }
  function baseURL(value) {
    const url = new URL(value || global.location && global.location.href || 'https://noriba.invalid/noriba-lab/');
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw Error('公開資料の接続先を確認してください。');
    return new URL('./', url).href;
  }
  function photoURL(value, stopId, base) {
    if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\]/.test(value)) throw Error('公開写真のURLを確認してください。');
    const root = new URL('public-data/photos/', baseURL(base)), url = new URL(value, baseURL(base));
    const tail = url.pathname.slice(root.pathname.length), match = /^(\d{3})(?:-(?:0[2-9]|[1-9]\d))?\.(?:jpe?g|png|webp)$/i.exec(tail);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || url.search || url.hash || url.username || url.password || !match || match[1] !== stopId) throw Error('MP' + stopId + 'の写真URLが一致しません。');
    return url.href;
  }
  function videoURL(value) {
    if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\]/.test(value)) throw Error('公開動画のURLを確認してください。');
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || !['www.youtube.com', 'youtube.com', 'youtu.be'].includes(url.hostname)) throw Error('公開動画のURLを確認してください。');
    const id = url.hostname === 'youtu.be' && /^\/[A-Za-z0-9_-]{11}$/.test(url.pathname) ? url.pathname.slice(1) : url.pathname === '/watch' ? url.searchParams.get('v') : /^\/shorts\/[A-Za-z0-9_-]{11}$/.test(url.pathname) ? url.pathname.slice(8) : '';
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) throw Error('公開動画の個別URLを確認してください。');
    return 'https://www.youtube.com/watch?v=' + id;
  }
  function validateCatalog(raw, options = {}) {
    if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.stops) || raw.stops.length > 5000) throw Error('公開資料の形式を確認してください。');
    if (!raw.stops.length) throw Error('公開案内に出力できる地点がありません。公開資料を再読込してください。');
    if (bytes(JSON.stringify(raw)) > LIMITS.catalogBytes) throw Error('公開資料の一覧が2MiBを超えています。');
    for(const stop of raw.stops)if(stop&&stop.elevationM!=null&&(typeof stop.elevationM!=='number'||!Number.isFinite(stop.elevationM)||stop.elevationM< -500||stop.elevationM>10000))throw Error('実MPの標高を確認してください。');
    const result = clone(raw), ids = new Set(), base = baseURL(options.baseURL);
    result.sourceNote = text(result.sourceNote, '公開資料の出典', 5000);
    if (result.reservationGuide) {
      result.reservationGuide.url = videoURL(result.reservationGuide.url);
      text(result.reservationGuide.title, '予約案内の説明', 240);
    }
    for (const stop of result.stops) {
      if (!stop || typeof stop.id !== 'string' || !/^\d{3}$/.test(stop.id) || ids.has(stop.id)) throw Error('公開資料のMP番号を確認してください。');
      ids.add(stop.id); text(stop.name, '乗り場名', 240, true);
      if ((stop.lat != null || stop.lon != null) && (typeof stop.lat !== 'number' || typeof stop.lon !== 'number' || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon) || Math.abs(stop.lat) > 90 || Math.abs(stop.lon) > 180)) throw Error('MP' + stop.id + 'の参考位置を確認してください。');
      if(stop.elevationM!=null&&(typeof stop.elevationM!=='number'||!Number.isFinite(stop.elevationM)||stop.elevationM< -500||stop.elevationM>10000))throw Error('MP'+stop.id+'の標高を確認してください。');
      text(stop.elevationSource,'標高の出典',900);text(stop.elevationBasis,'標高の根拠',900);
      for (const key of ['coordinateBasis', 'positionStatus', 'acquiredAt', 'note', 'address']) text(stop[key], 'MP' + stop.id + 'の説明', key === 'note' ? 2500 : 1000);
      validDay(text(stop.photoDate, '撮影日', 10));
      if (stop.confirmation != null && !['unconfirmed', 'document', 'field'].includes(stop.confirmation)) throw Error('確認状況を確認してください。');
      if (stop.photos == null) stop.photos = [];
      if (stop.videos == null) stop.videos = [];
      if (!Array.isArray(stop.photos) || stop.photos.length > 20 || !Array.isArray(stop.videos) || stop.videos.length > 20) throw Error('MP' + stop.id + 'の写真・動画の件数を確認してください。');
      const photos = new Set();
      for (const photo of stop.photos) {
        if (!photo || typeof photo !== 'object') throw Error('公開写真の形式を確認してください。');
        photo.url = photoURL(photo.url, stop.id, base);
        if (photos.has(photo.url)) throw Error('MP' + stop.id + 'の写真が重複しています。');
        photos.add(photo.url); text(photo.caption, '写真の説明', 240); text(photo.processingNote, '写真処理の記録', 350); validDay(text(photo.photographedAt, '写真の撮影日', 10));
      }
      for (const video of stop.videos) {
        if (!video || typeof video !== 'object') throw Error('公開動画の形式を確認してください。');
        video.url = videoURL(video.url); text(video.title || video.caption, '動画の説明', 240);
      }
    }
    return result;
  }
  function catalogSummary(catalog) {
    return { records: catalog.stops.length, photos: catalog.stops.reduce((n, s) => n + s.photos.length, 0), videoStops: catalog.stops.filter(s => s.videos.length).length, videos: catalog.stops.reduce((n, s) => n + s.videos.length, 0) };
  }
  function embeddedBytes(dataURL) {
    const match = typeof dataURL === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataURL);
    if (!match || match[2].length % 4 !== 0) throw Error('HTMLへ含める写真の形式を確認してください。');
    return match[2].length / 4 * 3 - (match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0);
  }
  function photoBudget(count) {
    const budget = Math.min(LIMITS.embeddedPhotoBytes, Math.floor((LIMITS.workspaceBytes - 4 * 1024 * 1024) * .75 / Math.max(count, 1)));
    if (budget < 16 * 1024) throw Error('写真が多すぎます。出力する地点を絞ってください。');
    return budget;
  }
  function recordFromStop(stop, photos) {
    const review = stop.locationReviewRequired === true || stop.excludeFromNearby === true;
    const notes = [stop.positionStatus, stop.note, stop.acquiredAt ? '受領資料：' + stop.acquiredAt : '', review ? '位置の再確認が必要な資料です。参考位置として表示しています。' : '', PHOTO_NOTE];
    if(stop.elevationM!=null)notes.push('参考標高 '+stop.elevationM+'m／'+(stop.elevationSource||'出典未記載')+'／'+(stop.elevationBasis||'登録座標に対応する参考値。測量値ではありません。'));
    if (stop.videos.length > 1) notes.push('関連動画（通信あり）：\n' + stop.videos.slice(1).map(v => (v.title || v.caption || '公開動画') + '\n' + v.url).join('\n'));
    return { municipality: '中間市', service: 'のるーとなかま', mpId: stop.id, name: stop.name, lat: stop.lat == null ? null : stop.lat, lon: stop.lon == null ? null : stop.lon, elevationM: stop.elevationM == null ? null : stop.elevationM, address: stop.address || '', observedAt: stop.photoDate || '', coordinateBasis: [stop.coordinateBasis || '',stop.elevationM==null?'':'参考標高 '+stop.elevationM+'m／'+(stop.elevationSource||'出典未記載')+'／'+(stop.elevationBasis||'登録座標に対応する参考値。測量値ではありません。')].filter(Boolean).join('／').slice(0,1000), confirmation: review ? 'unconfirmed' : stop.confirmation || 'document', locationReviewRequired: review, notes: notes.filter(Boolean).join('\n'), photo: photos[0] || null, additionalPhotos: photos.slice(1), video: stop.videos[0] ? { url: stop.videos[0].url, name: stop.videos[0].title || stop.videos[0].caption || '公開動画（通信あり）', mime: 'video/youtube' } : null };
  }
  async function prepareWorkspace(raw, options = {}) {
    const C = options.registry || global.MPFieldRegistry;
    if (!C || typeof C.validateWorkspace !== 'function') throw Error('現地資料の出力部品を読み込めませんでした。');
    const catalog = validateCatalog(raw, options), summary = catalogSummary(catalog), budget = photoBudget(summary.photos), signal = options.signal;
    const outputPhotos = catalog.stops.map(stop => new Array(stop.photos.length)), jobs = [];
    catalog.stops.forEach((stop, si) => stop.photos.forEach((photo, pi) => jobs.push({ stop, photo, si, pi })));
    const controller = new AbortController(), forwardAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', forwardAbort, { once: true });
    let next = 0, done = 0, failure;
    try {
      checkAbort(signal);
      const load = options.loadPhoto || ((photo, stop, opts) => loadPhoto(photo.url, { ...opts, environment: options.environment }));
      async function worker() {
        while (next < jobs.length && !failure) {
          checkAbort(controller.signal); const job = jobs[next++];
          try {
            const value = await load(job.photo, job.stop, { signal: controller.signal, maxBytes: budget });
            checkAbort(controller.signal); const url = typeof value === 'string' ? value : value && value.url;
            if (embeddedBytes(url) > budget) throw Error('HTML用の写真が容量の上限を超えています。');
            const media = { url, name: job.photo.caption || 'MP' + job.stop.id + 'の現地写真', mime: url.slice(5, url.indexOf(';')), processingNote: [job.photo.processingNote, PHOTO_NOTE].filter(Boolean).join('／') };
            if (job.photo.waitingArea) media.waitingArea = clone(job.photo.waitingArea);
            if (job.photo.capturePosition) media.capturePosition = clone(job.photo.capturePosition);
            outputPhotos[job.si][job.pi] = media; done++;
            if (options.onProgress) options.onProgress(done, jobs.length, job.stop.id);
          } catch (error) { if (!failure) { failure = controller.signal.aborted || signal && signal.aborted ? abortError() : new Error('MP' + job.stop.id + 'の写真を含められませんでした。' + (error.message || '再試行してください。')); controller.abort(); } throw failure; }
        }
      }
      const workers = await Promise.allSettled(Array.from({ length: Math.min(3, jobs.length) }, worker));
      if (failure) throw failure;
      const rejected = workers.find(result => result.status === 'rejected'); if (rejected) throw rejected.reason;
      checkAbort(signal);
      const workspace = C.validateWorkspace({ schemaVersion: 2, records: catalog.stops.map((stop, i) => recordFromStop(stop, outputPhotos[i])), updatedAt: '' });
      return { workspace, summary, catalog };
    } finally { if (signal) signal.removeEventListener('abort', forwardAbort); }
  }
  async function readBounded(response, maxBytes, signal) {
    checkAbort(signal);
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader(), parts = []; let size = 0;
      const cancel = () => { Promise.resolve(reader.cancel()).catch(() => {}); };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        while (true) {
          const part = await reader.read(); checkAbort(signal); if (part.done) break;
          if (!(part.value instanceof Uint8Array)) throw Error('公開資料のデータを読み取れません。');
          size += part.value.byteLength; if (size > maxBytes) throw Error('公開資料が容量の上限を超えています。'); parts.push(part.value);
        }
        if (!size) throw Error('公開資料のデータが空です。');
        const result = new Uint8Array(size); let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.byteLength; } return result;
      } catch (error) { cancel(); throw error; }
      finally { signal.removeEventListener('abort', cancel); if (reader.releaseLock) reader.releaseLock(); }
    }
    const value = new Uint8Array(await response.arrayBuffer()); checkAbort(signal);
    if (!value.byteLength || value.byteLength > maxBytes) throw Error('公開資料の容量を確認してください。'); return value;
  }
  async function request(url, options = {}) {
    const env = options.environment || global, controller = new AbortController(), signal = options.signal, abort = () => controller.abort();
    if (signal) signal.addEventListener('abort', abort, { once: true });
    let stopped;
    const interruption = new Promise((_, reject) => { stopped = () => reject(signal && signal.aborted ? abortError() : Error('公開資料の取得が時間内に完了しませんでした。もう一度作成してください。')); });
    controller.signal.addEventListener('abort', stopped, { once: true });
    const timer = env.setTimeout(() => controller.abort(), LIMITS.requestMs);
    try {
      checkAbort(signal);
      return await Promise.race([(async () => {
        const response = await env.fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-cache', signal: controller.signal }); checkAbort(controller.signal);
        if (!response || !response.ok || response.status !== 200 || response.redirected || response.url && response.url !== url) throw Error('公開資料を取得できませんでした。');
        const declared = response.headers && response.headers.get('content-length');
        if (declared !== null && declared !== undefined && (!/^\d+$/.test(declared) || !Number.isSafeInteger(Number(declared)) || Number(declared) < 1 || Number(declared) > options.maxBytes)) throw Error('公開資料の容量が正しくないか、上限を超えています。');
        return options.read(response, controller.signal);
      })(), interruption]);
    } catch (error) {
      if (signal && signal.aborted) throw abortError();
      if (controller.signal.aborted) throw Error('公開資料の取得が時間内に完了しませんでした。もう一度作成してください。');
      throw error;
    } finally { env.clearTimeout(timer); controller.signal.removeEventListener('abort', stopped); if (signal) signal.removeEventListener('abort', abort); }
  }
  async function loadCatalog(options = {}) {
    const base = baseURL(options.baseURL), url = new URL('public-data/udc2026.json', base).href;
    return request(url, { ...options, maxBytes: LIMITS.catalogBytes, read: async (response, signal) => { const body = await readBounded(response, LIMITS.catalogBytes, signal); return validateCatalog(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)), { baseURL: base }); } });
  }
  function imageKind(data) {
    if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg';
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => data[i] === n)) return 'image/png';
    if (String.fromCharCode(...data.slice(0, 4)) === 'RIFF' && String.fromCharCode(...data.slice(8, 12)) === 'WEBP') return 'image/webp';
    throw Error('JPEG・PNG・WebPの写真ではありません。');
  }
  async function loadPhoto(url, options = {}) {
    const env = options.environment || global, signal = options.signal;
    const blob = await request(url, { ...options, maxBytes: LIMITS.photoBytes, read: async (response, requestSignal) => {
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw Error('公開写真の形式を確認してください。');
      const value = new Blob([await readBounded(response, LIMITS.photoBytes, requestSignal)], { type: mime });
      if (imageKind(new Uint8Array(await value.slice(0, 12).arrayBuffer())) !== mime) throw Error('公開写真の内容と形式が一致しません。');
      return value;
    } });
    checkAbort(signal); let image, objectURL;
    try {
      image = await new Promise((resolve, reject) => {
        let settled = false, img;
        const cleanup = () => { env.clearTimeout(timer); if (signal) signal.removeEventListener('abort', cancel); if (img) img.onload = img.onerror = null; };
        const finish = (error, value) => { if (settled) { if (value && value.close) value.close(); return; } settled = true; cleanup(); if (error) { if (img) img.src = ''; reject(error); } else resolve(value); };
        const cancel = () => finish(abortError()), timer = env.setTimeout(() => finish(Error('写真の表示準備が時間内に完了しませんでした。')), LIMITS.requestMs);
        if (signal) signal.addEventListener('abort', cancel, { once: true });
        if (env.createImageBitmap) Promise.resolve(env.createImageBitmap(blob, { imageOrientation: 'from-image' })).then(value => finish(null, value), () => finish(Error('公開写真を表示できません。')));
        else { objectURL = env.URL.createObjectURL(blob); img = new env.Image(); img.onload = () => finish(null, img); img.onerror = () => finish(Error('公開写真を表示できません。')); img.src = objectURL; }
      });
      checkAbort(signal); const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
      if (!width || !height || width * height > 64000000) throw Error('公開写真の大きさを確認してください。');
      const canvas = env.document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false }); if (!ctx) throw Error('写真の縮小処理を開始できません。');
      let scale = Math.min(1, LIMITS.maxSide / Math.max(width, height));
      for (let round = 0; round < 8; round++, scale *= .8) {
        checkAbort(signal); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [.8, .68, .55]) { const value = canvas.toDataURL('image/jpeg', quality); if (embeddedBytes(value) <= (options.maxBytes || LIMITS.embeddedPhotoBytes)) return value; }
      }
      throw Error('写真をHTML用の容量に収められませんでした。');
    } finally { if (image && typeof image.close === 'function') image.close(); if (objectURL) env.URL.revokeObjectURL(objectURL); }
  }
  async function build(raw, options = {}) {
    const prepared = await prepareWorkspace(raw, options), builder = options.builder || global.MPFieldMapExport;
    checkAbort(options.signal); if (!builder || typeof builder.build !== 'function') throw Error('写真付き地図の出力部品を読み込めませんでした。');
    // Keep the editable registry's one-video format. Extra links belong to the public map only.
    const publicVideos = prepared.catalog.stops.map(stop => ({
      mpId: stop.id, links: stop.videos.slice(1).map(v => ({ id: new URL(v.url).searchParams.get('v'), title: v.title || v.caption || '地域別動画' }))
    }));
    const guide = prepared.catalog.reservationGuide;
    const reservationGuide = guide && { id: new URL(guide.url).searchParams.get('v'), title: guide.title };
    const result = builder.build(prepared.workspace, { publicVideos, reservationGuide, title: '中間市 登録済みのりばの写真付き地図', scopeLabel: '公開案内の登録分 ' + prepared.summary.records + '地点 ／ ' + PHOTO_NOTE + ' YouTube・オンライン背景は通信が必要です。', initialOnline: false });
    if (!result || typeof result.html !== 'string' || bytes(result.html) > LIMITS.htmlBytes) throw Error('写真付きHTMLが128MiBを超えています。出力する地点を絞ってください。');
    return { ...result, sourceSummary: prepared.summary };
  }
  let mounted = null, observer = null;
  function init() {
    const doc = global.document; if (!doc) return false;
    if (mounted && mounted.isConnected) return true;
    function mount() {
      const panel = doc.getElementById('field-registry-panel'), local = panel && panel.querySelector('.fr-map-export');
      if (!local || mounted && mounted.isConnected) return false;
      const wrapper = doc.createElement('section'); wrapper.id = 'public-field-export'; wrapper.className = 'fr-map-export';
      wrapper.innerHTML = '<h3>登録済みの写真をHTMLで持ち出す</h3><label>出力元<select id="pfe-source"><option value="public">公開案内に登録済みの地点・写真（中間市）</option><option value="local">この端末で登録した現地資料</option></select></label><section id="pfe-public"><p id="pfe-count" class="help" aria-live="polite">登録済みの公開資料を確認しています。</p><p>公開案内の写真をそのまま利用できます。再登録は不要です。写真はHTML用に縮小して同梱します。原本は変更しません。YouTube・オンライン背景は通信が必要です。</p><p class="help">中間市の公開登録分を出力します。いま表示している比較用の地域・配置案や、この端末の台帳は変更しません。</p><div class="fr-toolbar"><button id="pfe-build" type="button" class="button" disabled>① 登録済みの写真付きHTMLを作成</button><button id="pfe-cancel" type="button" class="text-button" hidden>作成を取り消す</button><button id="pfe-retry" type="button" class="text-button" hidden>公開資料を再読込</button></div><div id="pfe-ready" aria-live="polite"></div><span class="noriba-pass" aria-hidden="true"></span><p id="pfe-status" class="help" role="status" aria-live="polite"></p></section>';
      local.insertAdjacentElement('beforebegin', wrapper); mounted = wrapper;
      const $ = id => doc.getElementById(id), source = $('pfe-source');
      try { if (global.MPFieldRegistryUI && global.MPFieldRegistryUI.getState().records.some(r => r.active !== false && !r.archived)) source.value = 'local'; } catch (_) { /* Public export does not need the local registry. */ }
      let catalog, controller = null, generation = 0, catalogGeneration = 0, downloadURL = null;
      function clear() { if (downloadURL) global.URL.revokeObjectURL(downloadURL); downloadURL = null; $('pfe-ready').replaceChildren(); }
      function cancel(message) { generation++; if (controller) controller.abort(); controller = null; clear(); $('pfe-cancel').hidden = true; $('pfe-build').disabled = !catalog; if (message) $('pfe-status').textContent = message; }
      function switchSource() { cancel(''); local.hidden = source.value !== 'local'; $('pfe-public').hidden = source.value !== 'public'; }
      source.addEventListener('change', switchSource); $('pfe-cancel').addEventListener('click', () => cancel('HTMLの作成を取り消しました。')); switchSource();
      async function readCatalog() {
        cancel(''); catalog = null; $('pfe-build').disabled = true; $('pfe-retry').hidden = true; $('pfe-count').textContent = '登録済みの公開資料を確認しています。'; const token = ++catalogGeneration;
        try { const value = await loadCatalog(); if (token !== catalogGeneration) return; catalog = value; const s = catalogSummary(value); $('pfe-count').textContent = '出力対象：' + s.records + '地点・写真' + s.photos + '枚・公開動画リンク' + s.videoStops + '地点（中間市の公開登録分）'; $('pfe-build').disabled = !s.records; }
        catch (error) { if (token !== catalogGeneration) return; $('pfe-count').textContent = '公開資料を確認できませんでした。'; $('pfe-status').textContent = error.message; $('pfe-retry').hidden = false; }
      }
      $('pfe-retry').addEventListener('click', readCatalog);
      $('pfe-build').addEventListener('click', async () => {
        cancel(''); if (!catalog) return; const token = generation; controller = new AbortController(); const signal = controller.signal;
        $('pfe-build').disabled = true; $('pfe-cancel').hidden = false; $('pfe-status').textContent = '写真をHTML用に準備しています。';
        try {
          const result = await build(catalog, { signal, onProgress: (done, total) => { if (token === generation) $('pfe-status').textContent = '写真を準備しています：' + done + '／' + total + '枚'; } });
          if (token !== generation) return; checkAbort(signal);
          const blob = new Blob([result.html], { type: 'text/html;charset=utf-8' }); downloadURL = global.URL.createObjectURL(blob);
          const link = doc.createElement('a'); link.id = 'pfe-download'; link.className = 'button'; link.href = downloadURL; link.download = '中間市_登録済みのりば_写真付き地図.html'; link.textContent = '② できあがったHTMLを保存（約' + (blob.size / 1000000).toFixed(1) + 'MB）';
          link.addEventListener('click', event => { if (token !== generation || source.value !== 'public' || !downloadURL) { event.preventDefault(); return; } $('pfe-status').textContent = 'HTMLの保存を開始しました。端末にできたファイルを確認してください。'; });
          $('pfe-ready').replaceChildren(link); $('pfe-status').textContent = result.sourceSummary.records + '地点・写真' + result.sourceSummary.photos + '枚を含むHTMLができました。「②」を押して保存してください。';
        } catch (error) { if (token === generation) { clear(); $('pfe-status').textContent = error.message || 'HTMLを作成できませんでした。'; } }
        finally { if (token === generation) { controller = null; $('pfe-cancel').hidden = true; $('pfe-build').disabled = !catalog; } }
      });
      global.addEventListener('pagehide', () => cancel(''), { once: true }); readCatalog(); return true;
    }
    if (!mount() && !observer) { observer = new global.MutationObserver(() => { if (mount()) { observer.disconnect(); observer = null; } }); observer.observe(doc.documentElement, { childList: true, subtree: true }); }
    return true;
  }
  const api = Object.freeze({ LIMITS, PHOTO_NOTE, baseURL, photoURL, videoURL, validateCatalog, catalogSummary, embeddedBytes, photoBudget, recordFromStop, prepareWorkspace, readBounded, loadCatalog, loadPhoto, imageKind, build, init });
  global.PublicFieldExport = api; if (typeof module === 'object' && module.exports) module.exports = api;
  if (global.document) { if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', init, { once: true }); else init(); }
})(typeof window !== 'undefined' ? window : globalThis);

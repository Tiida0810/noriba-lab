(function (global) {
  'use strict';
  const PUBLIC_REGISTRATION_READY = true;
  const PUBLIC_EDITOR = 'https://noriba607-photo-pilot.berry-crown-1982.chatgpt.site/';
  const FIELDS = ['photoDate', 'landmark', 'description', 'confirmation', 'confirmedBy', 'confirmedAt', 'confirmationSource'];
  const copy = value => JSON.parse(JSON.stringify(value));

  function catalogSummary(publicData, stops) {
    const ids = new Set(stops.map(stop => stop.id)), photos = new Set();
    for (const row of publicData.stops || []) {
      if (!ids.has(String(row.id)) || row.active === false || row.archived === true || row.prototype === true || row.planLink && row.planLink.prototype === true) continue;
      const path = new RegExp('^public-data/photos/' + row.id + '(?:-[0-9]+)?\\.(jpg|jpeg|png|webp)$', 'i');
      for (const photo of Array.isArray(row.photos) ? row.photos : []) if (photo && typeof photo.url === 'string' && path.test(photo.url)) photos.add(photo.url);
    }
    const complete = Number.isInteger(publicData.totalPlanned) && publicData.totalPlanned > 0 && ids.size === publicData.totalPlanned;
    return '登録済み ' + stops.length + '地点・公開写真 ' + photos.size + '枚。地点を選ぶと登録写真を表示します。' + (complete ? '調査対象の全' + publicData.totalPlanned + '地点を収録しています。現在の運行・施設入口・待つ場所の確認とは別です。' : '全市の乗り場を網羅した一覧ではありません。');
  }

  function updatePublicLink(link, status, stop) {
    const available = PUBLIC_REGISTRATION_READY && stop && !stop.regionKey && stop.municipality === '中間市' && ['のるーとなかま','のるーと中間'].includes(stop.service) && typeof stop.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(stop.id);
    link.hidden = !available;
    if (available) {
      link.href = PUBLIC_EDITOR + '?stop=' + encodeURIComponent(stop.id);
      status.textContent = 'MP ' + stop.id + ' の管理者用画面を別タブで開きます。サインイン後、保存した専用JSONを読み込み、内容を確認して公開登録してください。リンクを開くだけでは公開されません。';
    } else {
      link.removeAttribute('href');
      status.textContent = stop?.regionKey ? 'この地域の記録は端末保存・専用JSON・現地台帳用JSONに保存できます。中間市専用の公開作成画面には送りません。' : '地点を選び、専用JSONを保存してから管理者用画面で読み込みます。管理者のサインインが必要です。';
    }
  }

  function bindPhotoStage(stage, image, onPoint) {
    // An empty SVG may not be hit-tested. Listen on the common ancestor of
    // both the image and the overlay, including any later SVG children.
    const click = event => {
      if (image.hidden || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      const rect = image.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      onPoint({ x, y });
    };
    stage.addEventListener('click', click);
    return () => stage.removeEventListener('click', click);
  }

  function createSession({ model, store, stops, ask = () => false, onChange = () => {}, verifyPhoto = async () => {} }) {
    const keyOf = stop => model.keyOfStop ? model.keyOfStop(stop) : stop.id;
    let state = { record: null, revision: 0, dirty: false, busy: false, storageWarning: '' };
    function emit(reason) { onChange(reason); }
    function idle() { if (state.busy) throw Error('処理が終わってから操作してください。'); }
    function discard() { return !state.dirty || ask('このMPの変更は端末に保存していません。変更を破棄して切り替えますか？'); }
    async function lock(job, reason) {
      idle(); state.busy = true; emit('busy');
      let completed = false;
      try { const result = await job(); completed = true; return result; }
      finally { state.busy = false; emit(completed ? reason : reason + '-failed'); }
    }
    async function stored(id) {
      try { return { row: await store.get(id), warning: '' }; }
      catch (error) { return { row: null, warning: error.message + ' 保存済み記録を確認できないため、新規の記録として編集中です。JSONの控えを保存できます。' }; }
    }
    async function select(id) {
      idle(); const stop = stops.find(item => keyOf(item) === id);
      if (!stop) throw Error('登録済みの地点を選んでください。');
      if (!discard()) return false;
      return lock(async () => {
        const loaded = await stored(id), record = loaded.row ? model.validate(loaded.row.record, stops) : model.blank(stop);
        if (record.photo) await verifyPhoto(record.photo);
        state = { ...state, record, revision: loaded.row ? loaded.row.revision : 0, dirty: false, storageWarning: loaded.warning };
        return true;
      }, 'select');
    }
    function mutate(change) {
      idle(); if (!state.record) throw Error('先に地点を選んでください。');
      const next = copy(state.record); change(next);
      state.record = next; state.dirty = true; emit('edit'); return true;
    }
    async function replacePhoto(file, prepare) {
      idle(); if (!state.record) throw Error('先に地点を選んでください。');
      if (state.record.photo && !ask('写真を替えると、編集中の範囲・目印・説明・確認記録を初期化します。元の写真・台帳は変更しません。写真を替えますか？')) return false;
      return lock(async () => {
        const prepared = await prepare(file);
        const next = model.resetConfirmation ? model.resetConfirmation(state.record) : copy(state.record);
        const photo = { dataUrl: prepared.media.url, width: prepared.width, height: prepared.height };
        for (const key of ['name', 'mime', 'capturePosition', 'processingNote', 'sourceService']) if (prepared.media[key] !== undefined) photo[key] = copy(prepared.media[key]);
        next.photo = model.normalizePhoto ? model.normalizePhoto(photo, state.record.stop) : photo;
        next.polygon = { points: [], closed: false, space: 'normalized-photo' };
        if (state.record.photo) { next.landmark = ''; next.description = ''; }
        next.photoDate = prepared.photoDate || ''; next.confirmation = 'unconfirmed'; next.confirmedBy = ''; next.confirmedAt = ''; next.confirmationSource = '';
        state.record = next; state.dirty = true; return true;
      }, 'photo');
    }
    function exportRecord() {
      idle(); if (!state.record) throw Error('先に地点を選んでください。');
      return model.validate({ ...copy(state.record), updatedAt: new Date().toISOString() }, stops);
    }
    async function save() {
      const record = exportRecord();
      return lock(async () => {
        const saved = await store.save(record, state.revision);
        if (!saved || !Number.isSafeInteger(saved.revision) || saved.revision < 1) throw Error('保存の完了を確認できませんでした。編集内容は画面に残しています。');
        const normalized = model.validate(saved.record, stops);
        if (keyOf(normalized.stop) !== keyOf(record.stop)) throw Error('保存結果のMPが一致しません。編集内容は画面に残しています。');
        state = { ...state, record: normalized, revision: saved.revision, dirty: false, storageWarning: '' };
        return copy(saved);
      }, 'save');
    }
    async function importFrom(read) {
      idle(); if (!discard()) return false;
      return lock(async () => {
        const text = await read(), record = model.parse ? model.parse(text, stops) : model.validate(JSON.parse(text), stops);
        await verifyPhoto(record.photo);
        const loaded = await stored(keyOf(record.stop));
        state = { ...state, record, revision: loaded.row ? loaded.row.revision : 0, dirty: true, storageWarning: loaded.warning };
        return true;
      }, 'import');
    }
    return Object.freeze({ snapshot: () => copy(state), select, mutate, replacePhoto, save, importFrom, exportRecord, list: () => lock(() => store.list(), 'list') });
  }

  let booted = false, refreshActiveCatalog = async () => ({ok:false,reason:'not-ready'}), selectRequestedStop = async () => ({ok:false,reason:'not-ready'});
  async function init() {
    if (booted || !global.document) return;
    booted = true;
    const document = global.document, $ = id => document.getElementById(id), model = global.WaitingAreaModel;
    const keyOf = stop => model.keyOfStop(stop);
    const stopLabel = stop => 'MP ' + stop.id + ' ' + stop.name + (stop.regionKey ? ' ／ ' + stop.service : '');
    let regionContext = null;
    let stops = [], session = null, selectedPoint = -1, overlayVisible = true, ready = false;
    let photoSources = null, photoToken = 0, photoLoading = false;
    const store = global.WaitingAreaStore.create();
    function say(text, error = false) { $('wa-message').textContent = text; $('wa-message').dataset.error = String(error); }
    function element(tag, attrs, text, svg = false) {
      const node = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
      for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function run(fn) { return Promise.resolve().then(fn).catch(error => { say(error.message || '処理を完了できませんでした。編集内容を確認してください。', true); return false; }); }
    function resetConfirmation(record) { record.confirmation = 'unconfirmed'; record.confirmedBy = ''; record.confirmedAt = ''; record.confirmationSource = ''; }
    function geometry(change) {
      const before = session.snapshot().record;
      session.mutate(record => { change(record); resetConfirmation(record); });
      if (before.confirmation === 'recorded') say('範囲を変更したため、確認状況を「候補・未確認」に戻しました。');
    }
    function filteredStops() {
      const query = $('wa-search').value.trim().toLocaleLowerCase('ja-JP');
      return stops.filter(stop => !query || (stop.id + ' ' + stop.name + ' ' + stop.service).toLocaleLowerCase('ja-JP').includes(query));
    }
    function renderCatalog() {
      const selected = session && session.snapshot().record, rows = filteredStops(), select = $('wa-stop');
      select.replaceChildren(element('option', { value: '' }, '地点を選んでください'));
      if (selected && !rows.some(stop => keyOf(stop) === keyOf(selected.stop))) select.append(element('option', { value: keyOf(selected.stop) }, '編集中：' + stopLabel(selected.stop)));
      for (const stop of rows) select.append(element('option', { value: keyOf(stop) }, stopLabel(stop)));
      select.value = selected ? keyOf(selected.stop) : '';
      $('wa-search-status').textContent = rows.length + '地点が該当。' + (selected && !rows.some(stop => keyOf(stop) === keyOf(selected.stop)) ? '編集中の地点は下に残しています。' : '');
    }
    function renderPolygon(record) {
      const svg = $('wa-overlay'); svg.replaceChildren();
      if (!record.photo || !overlayVisible) return;
      const width = record.photo.width, height = record.photo.height, scale = width / Math.max($('wa-stage').clientWidth, 1), points = record.polygon.points;
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      if (!points.length) return;
      const values = points.map(p => p.x * width + ',' + p.y * height).join(' '), shape = record.polygon.closed ? 'polygon' : 'polyline';
      svg.append(element(shape, { points: values, fill: 'none', stroke: 'white', 'stroke-width': 6, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }, undefined, true));
      if (record.polygon.closed) {
        const defs = element('defs', {}, undefined, true), pattern = element('pattern', { id: 'wa-hatch', patternUnits: 'userSpaceOnUse', width: 12 * scale, height: 12 * scale, patternTransform: 'rotate(45)' }, undefined, true);
        pattern.append(element('path', { d: 'M ' + 6 * scale + ' 0 V ' + 12 * scale, stroke: '#dc2626', 'stroke-width': 2 * scale }, undefined, true)); defs.append(pattern); svg.append(defs);
        svg.append(element('polygon', { points: values, fill: '#dc2626', 'fill-opacity': '.18' }, undefined, true));
      }
      svg.append(element(shape, { points: values, fill: record.polygon.closed ? 'url(#wa-hatch)' : 'none', stroke: '#dc2626', 'stroke-width': 3, 'stroke-dasharray': record.polygon.closed ? 'none' : '8 5', 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }, undefined, true));
      if (!record.polygon.closed || $('wa-adjust').open) points.forEach((point, i) => {
        svg.append(element('circle', { cx: point.x * width, cy: point.y * height, r: 12 * scale, fill: i === selectedPoint ? '#173e3a' : 'white', stroke: '#dc2626', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }, undefined, true));
        svg.append(element('text', { x: point.x * width, y: point.y * height, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: i === selectedPoint ? 'white' : '#173e3a', 'font-size': 13 * scale, 'font-weight': 700 }, String(i + 1), true));
      });
    }
    function renderDrawingHelp(record) {
      $('wa-drawing-help').textContent = !record.photo ? '写真を選んでから、境目に沿って3〜12点を順番に押してください。' : !record.polygon.closed ? '写真の境目を順に押します。3〜12点で囲み、「範囲を閉じる」を押してください。' : $('wa-adjust').open ? '点番号を選び、矢印で微調整できます。微調整を閉じると、番号を隠して範囲を表示します。' : '範囲を閉じました。番号を隠して表示しています。直す場合は「点の位置を微調整する」を開いてください。';
    }
    function refreshPhotoPresentation() {
      const record = session && session.snapshot().record;
      if (record) { renderPolygon(record); renderDrawingHelp(record); }
    }
    function closeAdjustment() { if ($('wa-adjust').open) $('wa-adjust').open = false; }
    function render() {
      const state = session ? session.snapshot() : { record: null, busy: true }, record = state.record;
      for (const node of document.querySelectorAll('input,select,textarea,button')) node.disabled = state.busy || !ready;
      for (const node of document.querySelectorAll('#wa-photo-choices button')) node.disabled = state.busy || !ready || photoLoading;
      $('wa-refresh-photos').disabled = state.busy || !ready || photoLoading;
      $('wa-editor').hidden = !record;
      updatePublicLink($('wa-public-link'), $('wa-public-status'), record && record.stop);
      if (!record) return;
      $('wa-current').textContent = stopLabel(record.stop);
      const location = record.stop.referenceLocation;
      $('wa-position').textContent = '地点の参考位置：' + location.lat.toFixed(6) + ', ' + location.lon.toFixed(6) + '。写真上の範囲は測量座標ではありません。';
      $('wa-position-note').textContent = record.stop.positionNote || '';
      $('wa-position-note').hidden = !record.stop.positionNote;
      $('wa-save-state').textContent = state.busy ? '処理中…' : state.dirty ? '変更あり・未保存' : state.storageWarning ? '端末の保存済み記録は未確認' : state.revision ? 'この端末に保存済み（更新 ' + state.revision + '）' : 'このMPの新しい記録・未保存';
      for (const key of FIELDS) if (document.activeElement !== $('wa-' + key)) $('wa-' + key).value = record[key];
      $('wa-evidence').hidden = record.confirmation !== 'recorded';
      const hasPhoto = !!record.photo, points = record.polygon.points, selectedValid = selectedPoint >= 0 && selectedPoint < points.length;
      $('wa-photo-empty').hidden = hasPhoto; $('wa-image').hidden = !hasPhoto;
      // SVGElement.hidden does not reflect the HTML hidden attribute.
      $('wa-overlay').toggleAttribute('hidden', !hasPhoto);
      if (hasPhoto) { if ($('wa-image').getAttribute('src') !== record.photo.dataUrl) $('wa-image').setAttribute('src', record.photo.dataUrl); }
      else $('wa-image').removeAttribute('src');
      $('wa-close-polygon').disabled = state.busy || !hasPhoto || points.length < 3 || record.polygon.closed;
      $('wa-center').disabled = state.busy || !hasPhoto || record.polygon.closed || points.length >= 12;
      $('wa-undo').disabled = $('wa-clear').disabled = state.busy || !points.length;
      $('wa-toggle').disabled = state.busy || !hasPhoto;
      $('wa-toggle').setAttribute('aria-pressed', String(overlayVisible)); $('wa-toggle').textContent = overlayVisible ? '範囲の色を隠す' : '範囲の色を表示';
      renderDrawingHelp(record);
      $('wa-confirmation-status').textContent = record.confirmation === 'recorded' ? '確認の記録として保存します。相手・日付・回答の3項目が必要です。安全性の認証ではありません。' : '待つ範囲の候補・未確認です。利用可否は自治体・運行事業者への確認が必要です。';
      $('wa-points').replaceChildren();
      points.forEach((_, i) => { const button = element('button', { type: 'button', 'aria-label': '点' + (i + 1) + 'を調整', 'aria-pressed': String(i === selectedPoint) }, String(i + 1)); button.disabled = state.busy; button.addEventListener('click', () => { if (session.snapshot().busy) return; selectedPoint = i; render(); }); $('wa-points').append(button); });
      for (const button of document.querySelectorAll('[data-wa-move]')) button.disabled = state.busy || !selectedValid;
      $('wa-reload').disabled = state.busy || !state.revision && !state.storageWarning;
      renderPolygon(record);
    }
    async function verifyPhoto(photo) {
      await new Promise((resolve, reject) => { const image = new global.Image(); image.onload = () => image.naturalWidth === photo.width && image.naturalHeight === photo.height ? resolve() : reject(Error('写真の実際のサイズと記録が一致しません。')); image.onerror = () => reject(Error('記録の写真を開けません。正しい専用JSONを選んでください。')); image.src = photo.dataUrl; });
    }
    async function refreshSaved() {
      try {
        const rows = await session.list(), known = rows.filter(row => stops.some(stop => keyOf(stop) === (row.key || row.id)));
        $('wa-saved').replaceChildren(element('option', { value: '' }, '保存済み記録を選ぶ'));
        for (const row of known.sort((a, b) => a.id.localeCompare(b.id, 'ja', { numeric: true }))) $('wa-saved').append(element('option', { value: row.key || row.id }, 'MP ' + row.id + ' ' + row.name + (regionContext ? ' ／ ' + row.service : '')));
        $('wa-stored-status').textContent = 'この端末に ' + rows.length + '地点を保存しています。' + (known.length < rows.length ? '現在の地点一覧にない記録は選択肢に含めていません。' : '');
      } catch (error) { $('wa-stored-status').textContent = error.message; }
    }
    async function refreshPhotos() {
      const state = session && session.snapshot(), stop = state && state.record && state.record.stop;
      if (!stop || !photoSources || state.busy) return;
      const token = ++photoToken;
      photoLoading = true; $('wa-photo-choices').replaceChildren();
      $('wa-photos-warning').hidden = true; $('wa-photos-warning').textContent = '';
      $('wa-photos-status').textContent = 'MP ' + stop.id + ' の登録済み写真を確認しています…'; $('wa-photos-status').insertAdjacentHTML('beforeend','<span class="noriba-pass" aria-hidden="true"></span>'); render();
      try {
        const result = await photoSources.list(stop);
        if (token !== photoToken || keyOf(session.snapshot().record.stop) !== keyOf(stop)) return;
        const photos = result.photos, warnings = result.warnings || [];
        $('wa-photos-status').textContent = photos.length ? 'MP ' + stop.id + ' の写真 ' + photos.length + '枚。使う写真を選んでください。' : warnings.length ? '確認できた保存先には、このMPの写真がありません。下の確認事項をご覧ください。' : 'このMPの公開写真・端末保存写真はありません。下から写真を選ぶか撮影できます。';
        if (warnings.length) { $('wa-photos-warning').textContent = warnings.join('\n'); $('wa-photos-warning').hidden = false; }
        photos.forEach((candidate, index) => {
          const card = element('figure', { class: 'wa-photo-choice' });
          const img = element('img', { src: candidate.url, alt: 'MP ' + stop.id + ' の登録写真 ' + (index + 1), loading: 'lazy' });
          const caption = element('figcaption');
          const title = element('strong', { class: 'wa-photo-title' }, candidate.name || 'MP ' + stop.id + ' の登録写真');
          const source = element('span', { class: 'wa-photo-source' }, candidate.sourceLabel + ' ／ ' + (candidate.role === 'additional' ? '追加写真' : '代表写真') + (candidate.photoDate ? ' ／ 撮影日 ' + candidate.photoDate : ' ／ 撮影日未記録'));
          caption.append(title, source);
          if (candidate.warning) caption.append(element('p', { class: 'wa-notice' }, candidate.warning));
          const button = element('button', { type: 'button', 'aria-label': '登録写真' + (index + 1) + 'を使う' }, 'この写真を使う');
          img.addEventListener('error', () => { img.alt = '写真のプレビューを表示できません。'; });
          button.addEventListener('click', () => run(async () => {
            const current = session.snapshot();
            if (photoLoading || token !== photoToken || !current.record || keyOf(current.record.stop) !== keyOf(stop)) throw Error('現在のMPの写真一覧を更新してから選んでください。');
            const changed = await session.replacePhoto(candidate, item => global.WaitingPhotoLoader.prepare(item, { stop: current.record.stop }));
            if (changed) { say('MP ' + candidate.stopId + ' の登録済み写真を読み込みました。元の写真・台帳は変更していません。下の写真に範囲の候補を描いてください。' + (candidate.warning ? ' ' + candidate.warning : '')); $('wa-stage').scrollIntoView({ block: 'center', behavior: 'auto' }); }
          }));
          card.append(img, caption, button); $('wa-photo-choices').append(card);
        });
      } catch (error) {
        if (token !== photoToken || keyOf(session.snapshot().record.stop) !== keyOf(stop)) return;
        $('wa-photos-status').textContent = '登録済み写真を確認できませんでした。一覧を更新するか、端末のファイルから写真を選んでください。';
        $('wa-photos-warning').textContent = error.message; $('wa-photos-warning').hidden = false;
      } finally { if (token === photoToken) { photoLoading = false; render(); } }
    }
    async function choose(id) {
      if (!id) { renderCatalog(); return; }
      const changed = await session.select(id); renderCatalog(); $('wa-saved').value = '';
      if (changed) { const state = session.snapshot(); say(state.storageWarning || (state.revision ? stopLabel(state.record.stop) + ' の保存済み記録を開きました。' : stopLabel(state.record.stop) + ' を選びました。登録済み写真か新しい写真を選んでください。'), !!state.storageWarning); $('wa-current').scrollIntoView({ block: 'start', behavior: 'auto' }); $('wa-current').focus({ preventScroll: true }); await refreshPhotos(); }
      return changed;
    }
    selectRequestedStop = async target => {
      if(!ready||!session)return {ok:false,reason:'not-ready'};
      if(!target||!target.mpId||!target.municipality)return {ok:false,reason:'地域と地点番号を確認してください。'};
      const matches=stops.filter(s=>String(s.id)===String(target.mpId)&&s.municipality===target.municipality&&(!target.service||s.service===target.service));
      if(matches.length!==1)return {ok:false,reason:'この地域の地点を一意に確認できません。サービス名と地点番号を選び直してください。'};
      const key=keyOf(matches[0]),state=session.snapshot();
      if(state.busy||photoLoading)return {ok:false,reason:'not-ready'};
      if(state.record&&keyOf(state.record.stop)===key){$('wa-current').scrollIntoView({block:'start'});return {ok:true,preserved:true};}
      try{return await choose(key)?{ok:true}:{ok:false,reason:'編集中の記録を保ちました。'};}catch(error){return {ok:false,reason:error.message};}
    };
    function addPoint(point) {
      const state = session.snapshot(), record = state.record;
      if (state.busy || !record || !record.photo || record.polygon.closed) return;
      if (record.polygon.points.length >= 12) throw Error('点は12個までです。');
      if (record.polygon.points.some(p => Math.hypot(p.x - point.x, p.y - point.y) < .005)) throw Error('ほかの点から少し離れた場所を選んでください。');
      selectedPoint = record.polygon.points.length;
      geometry(next => next.polygon.points.push(point));
    }
    function download(value, name) {
      const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' }), url = global.URL.createObjectURL(blob), link = element('a', { href: url, download: name });
      document.body.append(link); link.click(); link.remove(); global.setTimeout(() => global.URL.revokeObjectURL(url), 30000);
    }
    $('wa-search').addEventListener('input', renderCatalog);
    $('wa-stop').addEventListener('change', event => run(() => choose(event.target.value)).then(renderCatalog));
    $('wa-saved').addEventListener('change', event => run(() => choose(event.target.value)));
    $('wa-refresh-saved').addEventListener('click', () => run(refreshSaved));
    $('wa-refresh-photos').addEventListener('click', () => run(refreshPhotos));
    // A native details toggle is asynchronous and may be coalesced. Read its
    // current state, redraw only the photo/help, and leave focus and data intact.
    $('wa-adjust').addEventListener('toggle', refreshPhotoPresentation);
    for (const id of ['wa-photo', 'wa-camera']) $(id).addEventListener('change', event => { const file = event.target.files[0]; event.target.value = ''; if (!file) return; run(async () => { const changed = await session.replacePhoto(file, value => global.FieldCapturePhoto.prepare(value)); if (changed) say('写真を読み込みました。境目を順に押して範囲を描いてください。'); }); });
    bindPhotoStage($('wa-stage'), $('wa-image'), point => run(() => addPoint(point)));
    $('wa-center').addEventListener('click', () => run(() => addPoint({ x: .5, y: .5 })));
    $('wa-close-polygon').addEventListener('click', () => run(() => { geometry(record => { if (!model.validPolygon(record.polygon.points)) throw Error('線が交差しない、広さのある範囲を3〜12点で囲んでください。'); record.polygon.closed = true; }); closeAdjustment(); refreshPhotoPresentation(); say('範囲を閉じました。番号を隠して表示しています。確認状況を選んで、端末に保存してください。'); }));
    $('wa-undo').addEventListener('click', () => run(() => { selectedPoint = Math.max(-1, session.snapshot().record.polygon.points.length - 2); geometry(record => { record.polygon.closed = false; record.polygon.points.pop(); }); }));
    $('wa-clear').addEventListener('click', () => run(() => { if (!global.confirm('描いた範囲を消して、描き直しますか？')) return; selectedPoint = -1; geometry(record => { record.polygon = { points: [], closed: false, space: 'normalized-photo' }; }); }));
    $('wa-toggle').addEventListener('click', () => { if (session.snapshot().busy) return; overlayVisible = !overlayVisible; render(); });
    for (const button of document.querySelectorAll('[data-wa-move]')) button.addEventListener('click', () => run(() => { const [dx, dy] = button.dataset.waMove.split(',').map(Number); geometry(record => { const p = record.polygon.points[selectedPoint]; if (!p) throw Error('調整する点を選んでください。'); record.polygon.points[selectedPoint] = { x: Math.max(0, Math.min(1, p.x + dx * .005)), y: Math.max(0, Math.min(1, p.y + dy * .005)) }; if (record.polygon.closed && !model.validPolygon(record.polygon.points)) throw Error('線が交差するため、その方向には動かせません。'); }); }));
    for (const key of FIELDS) $('wa-' + key).addEventListener('input', event => run(() => session.mutate(record => { record[key] = event.target.value; })));
    $('wa-save').addEventListener('click', () => run(async () => { const saved = await session.save(); say('MP ' + saved.record.stop.id + ' をこの端末に保存しました。一般公開はしていません。'); await refreshSaved(); }));
    $('wa-reload').addEventListener('click', () => run(() => choose(keyOf(session.snapshot().record.stop))));
    $('wa-export').addEventListener('click', () => run(() => { const record = session.exportRecord(); download(record, 'MP' + record.stop.id + '-待つ範囲.json'); say('専用JSONのダウンロードを開始しました。端末のファイルで保存を確認してください。端末保存の状態は変えていません。'); }));
    $('wa-export-pc').addEventListener('click', () => run(() => { const record = session.exportRecord(); download(model.toCapture(record), 'MP' + record.stop.id + '-現地台帳へ追加.json'); say('PC用JSONのダウンロードを開始しました。本体の「現地資料の登録」から追加してください。'); }));
    $('wa-import').addEventListener('change', event => { const file = event.target.files[0]; event.target.value = ''; if (!file) return; run(async () => { if (file.size > model.MAX_BYTES) throw Error('専用JSONは12MiB以内です。'); const changed = await session.importFrom(() => file.text()); if (changed) { renderCatalog(); say('MP ' + session.snapshot().record.stop.id + ' の記録を読み込みました。まだ端末には保存していません。内容を確認してください。'); $('wa-current').scrollIntoView({ block: 'start', behavior: 'auto' }); await refreshPhotos(); } }); });
    for (const link of document.querySelectorAll('a')) link.addEventListener('click', event => { if (session && session.snapshot().busy) { event.preventDefault(); say('処理が終わってから移動してください。'); } });
    global.addEventListener('beforeunload', event => { const state = session && session.snapshot(); if (state && (state.dirty || state.busy)) { event.preventDefault(); event.returnValue = ''; } });
    global.addEventListener('resize', () => { if (session && session.snapshot().record) renderPolygon(session.snapshot().record); });
    async function loadCatalog() {
      $('wa-retry').hidden = true; $('wa-retry').disabled = true;
      try {
        if(global.location?.search && new URLSearchParams(global.location.search).has('region') && !global.WaitingRegionContext)throw Error('地域の接続部品を読み込めません。本体から開き直してください。');
        regionContext = global.WaitingRegionContext ? global.WaitingRegionContext.read() : null;
        let publicData = null, contextWarning = '';
        if (regionContext) {
          try{regionContext=regionContext.withRecords(await global.WaitingPhotoSources.registeredRecords());}
          catch(error){contextWarning='現地メモの保存先は確認できませんでした：'+error.message;}
          stops = regionContext.stops.map(model.normalizeStop);
          photoSources = global.WaitingPhotoSources.create({ allowRegional: true, getRecords: regionContext.getRecords });
          $('wa-search').placeholder = '番号・乗り場名・サービス名';
          for(const link of document.querySelectorAll('footer a'))if(link.getAttribute('href')?.startsWith('index.html'))link.href = 'index.html?from=workspace&region=' + encodeURIComponent(regionContext.regionKey);
          const instructions = $('wa-public-instructions'); if(instructions)instructions.hidden = true;
        } else {
          const response = await global.fetch('../public-data/udc2026.json', { cache: 'no-store' });
          if (!response.ok) throw Error('地点一覧を読み込めませんでした。接続を確認して再試行してください。');
          publicData = await response.json();
          stops = model.catalog(publicData);
          photoSources = global.WaitingPhotoSources.create({ publicData });
        }
        session = createSession({ model, store, stops, ask: message => global.confirm(message), verifyPhoto, onChange: reason => { if (['select', 'photo', 'import'].includes(reason)) { selectedPoint = -1; overlayVisible = true; } if (['select', 'photo', 'import', 'save'].includes(reason)) closeAdjustment(); render(); } });
        ready = true; renderCatalog(); render();
        $('wa-catalog-status').textContent = regionContext ? regionContext.label + ' ／ 登録済み ' + stops.length + '地点。サービス別に選び、この端末の登録写真で範囲を作れます。' + (regionContext.excludedPositionCount ? ' 座標未登録の台帳 '+regionContext.excludedPositionCount+'地点は対象外です。' : '') : catalogSummary(publicData, stops);
        say('記録を作る地点を選んでください。番号は初期選択していません。' + contextWarning, !!contextWarning);
        await refreshSaved();return true;
      } catch (error) { say(error.message || '地点一覧を読み込めませんでした。', true); $('wa-retry').hidden = false; $('wa-retry').disabled = false;return false; }
    }
    refreshActiveCatalog = async (options = {}) => {
      const state=session?.snapshot();
      if(!session||!ready||state?.busy||photoLoading)return {ok:false,reason:'busy',preserved:true};
      if(state.dirty&&options.preserveDraft){
        $('wa-catalog-update-status').textContent='編集中の範囲を保ったため、地点一覧の更新は保留しています。保存後に「地点一覧を更新」を押してください。';
        return {ok:false,reason:'unsaved',preserved:true};
      }
      if(state.dirty&&!global.confirm('編集中の範囲はまだ保存していません。未保存の変更を破棄して地点一覧を更新しますか？'))return {ok:false,reason:'cancelled',preserved:true};
      const selected=state.record?keyOf(state.record.stop):null;
      ready=false;render();
      const loaded=await loadCatalog();
      if(loaded&&selected&&stops.some(stop=>keyOf(stop)===selected))await choose(selected);
      if(!loaded){ready=!!session;render();}
      $('wa-catalog-update-status').textContent=loaded?'現在の地域・現地台帳から地点一覧を更新しました。':'一覧を更新できませんでした。表示中の記録を確認してください。';
      return {ok:loaded,updated:loaded,reason:loaded?'updated':'load-failed'};
    };
    $('wa-refresh-catalog').addEventListener('click', () => run(()=>refreshActiveCatalog()));
    $('wa-retry').addEventListener('click', () => run(loadCatalog));
    await loadCatalog();
  }
  const api = Object.freeze({ createSession, bindPhotoStage, updatePublicLink, catalogSummary, init, refreshCatalog: options => refreshActiveCatalog(options), selectStop:target=>selectRequestedStop(target) });
  global.WaitingAreaUI = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global.document) { if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', init, { once: true }); else init(); }
})(typeof window !== 'undefined' ? window : globalThis);

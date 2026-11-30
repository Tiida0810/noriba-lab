(function (global) {
  'use strict';
  const MAX_BYTES = 2 * 1024 * 1024;
  let api, data, ui, selection, selectedStop = '', lastDraw, overlay, enabled = true, loading, refreshing;
  const markers = new Map();
  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value : '';
  function point(value) { return !!value && typeof value.lat === 'number' && typeof value.lon === 'number' && Number.isFinite(value.lat) && Number.isFinite(value.lon) && Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180; }
  function distance(a, b) {
    if (!point(a) || !point(b)) return null;
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }
  function safeURL(raw, kind) {
    if (typeof raw !== 'string' || raw.length > 3000 || /[\u0000-\u0020\u007f\\]/.test(raw)) return '';
    const origin = global.location && /^https?:$/.test(global.location.protocol) ? global.location.href : 'https://noriba.invalid/noriba-lab/';
    try {
      const url = new URL(raw, origin);
      if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return '';
      if (kind === 'photo') {
        const base = new URL('public-data/', origin);
        if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || !/\.(jpe?g|png|webp)$/i.test(url.pathname)) return '';
      } else if (kind === 'video') {
        if (url.protocol !== 'https:' || !['www.youtube.com', 'youtube.com', 'youtu.be'].includes(url.hostname)) return '';
        if (url.hostname === 'youtu.be' ? !/^\/[A-Za-z0-9_-]{11}$/.test(url.pathname) : !(/^\/(watch|shorts\/[A-Za-z0-9_-]{11})$/.test(url.pathname) && (url.pathname !== '/watch' || /^[A-Za-z0-9_-]{11}$/.test(url.searchParams.get('v') || '')))) return '';
      } else if (url.protocol !== 'https:') return '';
      return url.href;
    } catch (_) { return ''; }
  }
  function validate(raw) {
    if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.stops) || !Array.isArray(raw.facilities) || raw.stops.length > 5000 || raw.facilities.length > 500) throw Error('公開データの形式を確認してください。');
    function unique(rows, label) {
      const ids = new Set();
      for (const row of rows) {
        if (!row || typeof row.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(row.id) || !text(row.name).trim() || text(row.name).length > 300 || ids.has(row.id)) throw Error(label + 'の番号・名称を確認してください。');
        if ((row.lat != null || row.lon != null) && !point(row)) throw Error(label + 'の座標を確認してください。');
        ids.add(row.id);
      }
    }
    unique(raw.stops, '実MP'); unique(raw.facilities, '施設');
    return { ...raw, stops: raw.stops.map(s => ({ ...s, photos: list(s.photos).filter(p => p && safeURL(p.url, 'photo')), videos: list(s.videos).filter(v => v && safeURL(v.url, 'video')) })), facilities: raw.facilities.map(f => ({ ...f, aliases: list(f.aliases).filter(a => typeof a === 'string'), candidateMpIds: list(f.candidateMpIds).map(String) })) };
  }
  function candidates(facility, stops) {
    const byId = new Map(stops.map(s => [s.id, s]));
    return list(facility.candidateMpIds).map(id => { const stop = byId.get(String(id)); return { id: String(id), stop, distanceM: stop && !stop.excludeFromNearby ? distance(facility, stop) : null }; });
  }
  function nearby(facility, stops, count = 5) {
    if (!point(facility)) return [];
    return stops.filter(s => point(s) && !s.excludeFromNearby).map(stop => ({ id: stop.id, stop, distanceM: distance(facility, stop) })).sort((a, b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id)).slice(0, count);
  }
  function planDistances(facility, summary) {
    if (!point(facility) || !summary || summary.key !== 'nakama') return [];
    const pool = new Map(list(summary.stops).map(s => [String(s.id), s]));
    return list(summary.scenarios).map((scenario, i) => {
      const active = list(scenario.activeStopIds).map(id => pool.get(String(id))).filter(Boolean).concat(list(scenario.customStops).filter(s => s.active !== false));
      const measured = active.filter(point).map(stop => ({ stop, distanceM: distance(facility, stop) })).sort((a, b) => a.distanceM - b.distanceM);
      const letter = String.fromCharCode(65 + i), name = text(scenario.label).replace(new RegExp('^' + letter + '(?:案)?\\s*[:：]\\s*'), '');
      return { label: letter + '案' + (name ? '：' + name : ''), count: active.length, nearest: measured[0] || null };
    });
  }
  function el(tag, attrs, value) {
    const node = global.document.createElement(tag);
    for (const [name, val] of Object.entries(attrs || {})) node.setAttribute(name, String(val));
    if (value !== undefined) node.textContent = value;
    return node;
  }
  function button(label, handler, attrs) { const node = el('button', { type: 'button', class: 'lg-button', ...attrs }, label); node.addEventListener('click', handler); return node; }
  function note(value) { return el('p', { class: 'lg-note' }, value); }
  function status(value, error) { ui.status.textContent = value; ui.status.setAttribute('role', error ? 'alert' : 'status'); }
  function metres(value) { return value == null ? '未算出' : Math.round(value).toLocaleString('ja-JP') + ' m'; }
  function currentFacility() { return data && data.facilities.find(f => f.id === selection); }
  function link(label, url, kind) { const safe = safeURL(url, kind); return safe ? el('a', { href: safe, target: '_blank', rel: 'noopener noreferrer', class: 'lg-link' }, label) : null; }
  function openHome() {
    const result = api && api.workspace && api.workspace.navigate('home', { focus: false });
    if (result && result.ok === false) { status(result.reason || '入力中の内容を確認してください。', true); return false; }
    if (data) renderPlans();
    ui.host.scrollIntoView({ block: 'start', behavior: 'auto' }); ui.heading.focus({ preventScroll: true }); return true;
  }
  async function ensureRegion() {
    if (!api) throw Error('配置検討の画面を準備しています。');
    if (api.getRegionSummary().key !== 'nakama') {
      const changed = await api.setRegion('nakama');
      if (changed === false || api.getRegionSummary().key !== 'nakama') throw Error('中間市へ切り替えられませんでした。入力中の内容を確認してください。');
    }
  }
  async function focusMap(target) {
    if (!point(target) || target.excludeFromNearby) return;
    try {
      await ensureRegion(); enabled = true; ui.mapCheck.checked = true;
      const ok = api.publicWaitingMap.focusReference(target.lon, target.lat);
      if (!ok) throw Error('地図へ移動できませんでした。入力中の内容を確認してください。');
      api.publicWaitingMap.refresh();
    } catch (error) { status(error.message, true); }
  }
  function media(stop, host) {
    if (stop.excludeFromNearby) host.append(note('位置の再確認が必要なため、近隣候補の距離計算と地図への表示から除外しています。'));
    if (!stop.photos.length) host.append(note('このMPの写真は応募版に未収録です。'));
    for (const photo of stop.photos) {
      const figure = el('figure', { class: 'lg-photo' });
      const image = el('img', { src: safeURL(photo.url, 'photo'), alt: text(photo.caption) || stop.id + ' ' + stop.name + 'の現地写真', loading: 'lazy' });
      image.addEventListener('error', () => { image.hidden = true; figure.append(note('写真を読み込めませんでした。接続を確認して開き直してください。')); }, { once: true });
      figure.append(image, el('figcaption', {}, (text(photo.caption) || '現地の状況') + ' ／ 撮影日：' + (text(photo.photographedAt) || '未確認'))); host.append(figure);
    }
    for (const video of stop.videos) { const a = link(text(video.title) || 'MP ' + stop.id + ' の公開動画を見る', video.url, 'video'); if (a) host.append(a); }
    if (!stop.videos.length) host.append(note('このMPの公開動画リンクは未収録です。'));
    host.append(note('写真・動画は撮影時点の記録です。待つ場所の現在の状況、進入できる入口、横断箇所は別に確認してください。'));
    const dl = el('dl', { class: 'lg-facts' });
    for (const [key, value] of [['位置の確認', text(stop.positionStatus) || '未確認'], ['座標の根拠', text(stop.coordinateBasis) || '未記録'], ['参考座標', point(stop) ? stop.lat.toFixed(6) + ', ' + stop.lon.toFixed(6) : '未収録'], ['取得記録', text(stop.acquiredAt) || '未記録'], ['写真原本', stop.photoAvailable ? '所持（応募版の写真収録とは別集計）' : '未確認'], ['動画原本', stop.videoAvailable ? '所持（公開動画リンクとは別集計）' : '未確認']]) dl.append(el('dt', {}, key), el('dd', {}, value));
    host.append(dl); if (text(stop.note)) host.append(el('p', { class: 'lg-caution' }, stop.note));
  }
  function showStop(id, trigger) {
    if (!data) return;
    const stop = data.stops.find(s => s.id === id); if (!stop) return;
    selectedStop = id; ui.detailTitle.textContent = '実MP ' + stop.id + '　' + stop.name; ui.detail.replaceChildren();
    media(stop, ui.detail);
    if (point(stop) && !stop.excludeFromNearby) ui.detail.append(button('参考位置を配置検討の地図で見る', () => { closeDialog(); focusMap(stop); }));
    ui.returnFocus = trigger || global.document.activeElement; ui.dialog.hidden = false;
    if (!ui.dialog.open) { if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal(); else ui.dialog.setAttribute('open', ''); }
    draw();
  }
  function closeDialog() { if (ui.dialog.open && typeof ui.dialog.close === 'function') ui.dialog.close(); else ui.dialog.removeAttribute('open'); ui.dialog.hidden = true; ui.detail.replaceChildren(); if (ui.returnFocus && ui.returnFocus.isConnected) ui.returnFocus.focus({ preventScroll: true }); }
  function candidateCard(item, source) {
    const card = el('article', { class: 'lg-stop-card' }), heading = el('h4', {}, 'MP ' + item.id + (item.stop ? '　' + item.stop.name : ''));
    card.append(heading);
    if (!item.stop) { card.append(el('p', { class: 'lg-caution' }, 'この番号は応募版の実MP台帳に未収録です。距離や現地資料は表示できません。')); return card; }
    const stop = item.stop;
    card.append(el('p', { class: 'lg-distance' }, '直線距離 ' + metres(item.distanceM)), note(source));
    if (stop.excludeFromNearby) card.append(el('p', { class: 'lg-caution' }, text(stop.note) || '位置の再確認待ち。距離順・地図表示の対象外です。'));
    card.append(note('応募版の写真 ' + stop.photos.length + '枚 ／ 公開動画 ' + stop.videos.length + '本'));
    const actions = el('div', { class: 'lg-actions' });
    const open = button('写真・動画と確認状況', () => showStop(stop.id, open)); actions.append(open);
    if (point(stop) && !stop.excludeFromNearby) actions.append(button('参考位置を見る', () => { selectedStop = stop.id; focusMap(stop); }));
    card.append(actions); return card;
  }
  function renderPlans() {
    const facility = currentFacility(); ui.plans.replaceChildren(); if (!facility) return;
    let summary; try { summary = api.getRegionSummary(); } catch (_) { return; }
    if (summary.key !== 'nakama') {
      ui.plans.append(note('配置検討の対象地域は現在「' + summary.label + '」です。中間市の案を読み込むと、選んだ施設との位置関係を比べられます。'), button('中間市の配置案を読み込む', async () => { try { await ensureRegion(); renderPlans(); } catch (e) { status(e.message, true); } })); return;
    }
    if (!point(facility)) { ui.plans.append(note('施設の位置が未確認のため、配置案との距離は算出しません。')); return; }
    const table = el('table', { class: 'lg-table' }), head = el('thead'), row = el('tr');
    for (const title of ['配置案', '案内とは別の配置点', '施設代表点との最短の直線距離']) row.append(el('th', { scope: 'col' }, title));
    head.append(row); table.append(head); const body = el('tbody');
    for (const result of planDistances(facility, summary)) { const tr = el('tr'); tr.append(el('th', { scope: 'row' }, result.label), el('td', {}, result.count + '地点'), el('td', {}, result.nearest ? metres(result.nearest.distanceM) + ' ／ 配置点 ' + result.nearest.stop.id : '比較できる配置点なし')); body.append(tr); }
    table.append(body); const scroll = el('div', { class: 'lg-table-scroll' }); scroll.append(table); ui.plans.append(scroll);
    ui.plans.append(note('上表は現在のA・B・C案の配置点との比較です。初期213地点は計算した仮配置で、実MP169地点と同じ番号でも結び付けません。道路距離・人口・標高を用いる既存の比較は、施設評価点として追加した後に確認できます。'));
    ui.plans.append(button('施設評価点の入力欄へ引き継ぐ', () => prepareFacility(facility)), button('A・B・C案の比較画面を開く', () => { const result = api.workspace.navigate('compare', { audience: 'municipal' }); if (result && !result.ok) status(result.reason, true); }));
  }
  function prepareFacility(facility) {
    if (!point(facility)) return;
    const ids = ['landmark-name', 'landmark-address', 'landmark-lat', 'landmark-lon', 'landmark-z', 'landmark-memo'];
    if (ids.some(id => global.document.getElementById(id).value.trim())) { status('施設評価点の入力欄に編集中の内容があります。反映または消去してから引き継いでください。', true); return; }
    const result = api.workspace.navigate('facilities', { audience: 'municipal', focus: false }); if (result && !result.ok) { status(result.reason, true); return; }
    const values = [facility.name, text(facility.address), facility.lat, facility.lon, '', ('UDC施設一覧／' + text(facility.pointNote) + '／入口：' + (text(facility.entranceStatus) || '未確認') + '／' + list(facility.sourceUrls).join(' ')).slice(0, 1000)];
    ids.forEach((id, i) => { global.document.getElementById(id).value = values[i]; });
    const field = global.document.getElementById('landmark-name'), details = field.closest('details'); if (details) details.open = true;
    field.scrollIntoView({ block: 'center' }); field.focus();
    const noteId = 'lg-prepared-note'; let prepared = global.document.getElementById(noteId); if (!prepared) { prepared = el('p', { id: noteId, class: 'lg-caution', role: 'status' }); details.insertBefore(prepared, details.children[1]); }
    prepared.textContent = '「' + facility.name + '」の代表点を入力しました。内容を確認し「3案共通の評価点として追加」を押してください。標高は未取得のため空欄です。入口を確定した位置ではありません。';
  }
  function renderFacility() {
    const f = currentFacility();
    if (!f) { for (const node of [ui.facility, ui.candidates, ui.nearby, ui.plans]) node.replaceChildren(); draw(); return; }
    ui.facility.replaceChildren();
    ui.facility.append(el('h3', {}, f.name), note(text(f.address) || '住所未収録'));
    if (list(f.aliases).length) ui.facility.append(note('検索別名：' + f.aliases.join('、')));
    ui.facility.append(el('p', { class: 'lg-caution' }, '位置：' + (point(f) ? f.pointStatus === 'entrance-confirmed' ? '確認済み入口' : '施設代表点（入口・校門は未確認）' : '位置確認待ち') + ' ／ 経路：' + (text(f.routeStatus) || '未確認')));
    if (text(f.pointNote)) ui.facility.append(note(f.pointNote)); if (text(f.entranceStatus)) ui.facility.append(note('入口・出口：' + f.entranceStatus));
    if (text(f.note)) ui.facility.append(el('p', { class: 'lg-caution' }, f.note));
    const sources = el('div', { class: 'lg-actions' }); list(f.sourceUrls).forEach((url, i) => { const a = link('施設の出典 ' + (i + 1), url, 'source'); if (a) sources.append(a); }); ui.facility.append(sources);
    ui.candidates.replaceChildren(); const mapped = candidates(f, data.stops);
    if (!mapped.length) ui.candidates.append(note('この施設の確認候補MPは未確定です。入口と周辺の乗降場所を確認してください。'));
    mapped.forEach(item => ui.candidates.append(candidateCard(item, '事前調査の周辺候補。施設入口からの最寄りや徒歩経路としては未確定です。')));
    ui.nearby.replaceChildren(); const near = nearby(f, data.stops);
    if (!near.length) ui.nearby.append(note('施設の代表座標が未確認のため、距離順の候補は表示しません。'));
    near.forEach(item => ui.nearby.append(candidateCard(item, '登録済み実MPのうち位置を比較できる地点から、直線距離順に表示しています。')));
    renderPlans(); draw();
  }
  function renderChoices() {
    if (!data) return;
    const q = ui.search.value.trim().toLocaleLowerCase('ja-JP'), filtered = data.facilities.filter(f => [f.name, f.address, ...f.aliases].join(' ').toLocaleLowerCase('ja-JP').includes(q));
    const previous = selection;
    if (!filtered.some(f => f.id === selection)) { selection = filtered[0] && filtered[0].id; selectedStop = ''; }
    ui.choices.replaceChildren();
    for (const f of filtered) { const b = button((f.priority ? '先行5施設　' : '') + f.name, () => { selection = f.id; renderChoices(); renderFacility(); }, { 'aria-pressed': String(f.id === selection), class: 'lg-facility-button' }); ui.choices.append(b); }
    ui.searchCount.textContent = filtered.length + '施設 ／ 登録 ' + data.facilities.length + '施設';
    if (!filtered.length) ui.choices.append(note('一致する施設はありません。施設名・住所・旧名で検索できます。'));
    if (previous !== selection || !filtered.length) renderFacility();
  }
  function draw(context) {
    if (context) lastDraw = context;
    if (!ui || !data || !lastDraw) return;
    const { map, xy, region } = lastDraw, canvas = global.document.getElementById('planner-map');
    if (!canvas) return;
    if (!overlay) { overlay = el('div', { class: 'lg-map-overlay', 'aria-label': '応募版の実MP参考位置' }); canvas.parentElement.append(overlay); }
    const box = canvas.getBoundingClientRect(), parentBox = canvas.parentElement.getBoundingClientRect();
    Object.assign(overlay.style, { left: box.left - parentBox.left - canvas.parentElement.clientLeft + 'px', top: box.top - parentBox.top - canvas.parentElement.clientTop + 'px', width: box.width + 'px', height: box.height + 'px' });
    const chosen = new Set(list(currentFacility() && currentFacility().candidateMpIds)), visible = new Set();
    if (enabled && region.key === 'nakama') for (const stop of data.stops) {
      if (!point(stop) || stop.excludeFromNearby) continue;
      const pos = xy(stop); if (!Array.isArray(pos) || !pos.every(Number.isFinite) || pos[0] < 0 || pos[1] < 0 || pos[0] > map.width || pos[1] > map.height) continue;
      let marker = markers.get(stop.id);
      if (!marker) { marker = button('', () => showStop(stop.id, marker), { class: 'lg-marker', 'aria-label': '実MP ' + stop.id + ' ' + stop.name + 'の現地資料' }); markers.set(stop.id, marker); overlay.append(marker); }
      const highlighted = chosen.has(stop.id) || selectedStop === stop.id;
      marker.classList.toggle('lg-marker-selected', highlighted); marker.textContent = highlighted ? '実MP ' + stop.id : ''; marker.title = '実MP ' + stop.id + ' ' + stop.name; marker.hidden = false;
      marker.style.left = pos[0] * box.width / map.width + 'px'; marker.style.top = pos[1] * box.height / map.height + 'px'; visible.add(stop.id);
    }
    for (const [id, marker] of markers) if (!visible.has(id)) marker.hidden = true;
  }
  async function fetchData() {
    const controller = new AbortController(), timeout = global.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await global.fetch('./public-data/udc2026.json', { credentials: 'omit', cache: 'no-cache', signal: controller.signal });
      if (!response.ok) throw Error('公開データを読み込めませんでした（' + response.status + '）。');
      if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      const body = await response.text(); if (new TextEncoder().encode(body).length > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      return validate(JSON.parse(body));
    } finally { global.clearTimeout(timeout); }
  }
  function mount() {
    const host = global.document.getElementById('landmark-guide'); if (!host) return false;
    host.replaceChildren();
    const heading = el('h2', { id: 'lg-heading', tabindex: '-1' }, '施設から実際の乗り場を確認する');
    const intro = el('p', { class: 'lg-intro' }, '現地情報と地域データを結び、利用者の乗り場探しと、担当者の乗り場配置・案内業務を支援します。');
    const statusNode = el('p', { class: 'lg-note', role: 'status', 'aria-live': 'polite' }, '公開データを読み込んでいます…');
    const summary = el('p', { class: 'lg-summary' });
    const source = note(''), refreshButton = button('公開収録データを更新', () => refresh());
    const searchLabel = el('label', { class: 'lg-search-label' }, '施設名・住所・旧名から選ぶ'), search = el('input', { type: 'search', id: 'lg-search', placeholder: '例：イオン、なかま病院、中間南小学校' }); searchLabel.append(search);
    const searchCount = el('p', { class: 'lg-note', role: 'status' }), choices = el('div', { class: 'lg-choices' }), facility = el('section', { class: 'lg-facility' });
    const candidatesHost = el('div', { class: 'lg-cards' }), nearbyHost = el('div', { class: 'lg-cards' }), plans = el('div', { class: 'lg-plans' });
    const nearDetails = el('details', { class: 'lg-details' }); nearDetails.append(el('summary', {}, '登録済み地点の中で、直線距離が近い候補を確認'), note('施設代表点からの直線距離です。全市の最寄り、徒歩経路、歩行時間、安全性や利用可能性を示しません。線路・横断箇所・入口の違いを確認してください。'), nearbyHost);
    const staff = el('details', { class: 'lg-details' }); staff.append(el('summary', {}, '担当者向け：施設アクセスと配置案を比較'), note('同じ施設を起点に現地資料と配置案を確認します。担当者による導入・評価実績は未確認です。'), plans);
    staff.addEventListener('toggle', () => { if (staff.open && data) renderPlans(); });
    const mapLabel = el('label', { class: 'lg-map-toggle' }), mapCheck = el('input', { type: 'checkbox' }); mapCheck.checked = true;
    mapLabel.append(mapCheck, global.document.createTextNode('配置検討の地図に実MPの参考位置を表示（青緑の丸）'));
    host.append(el('p', { class: 'lg-eyebrow' }, 'のるーとなかま / 現地資料と施設'), heading, intro, summary, source, statusNode, refreshButton, searchLabel, searchCount, choices, facility, el('h3', {}, '周辺MPの確認候補'), note('事前調査で挙がった候補です。施設入口からの最寄り・徒歩経路として確定した一覧ではありません。'), candidatesHost, nearDetails, staff, mapLabel);
    const dialog = el('dialog', { class: 'lg-dialog', 'aria-labelledby': 'lg-detail-title' }), detailTitle = el('h2', { id: 'lg-detail-title' }), detail = el('div');
    const dialogHead = el('div', { class: 'lg-dialog-heading' }); dialogHead.append(detailTitle, button('閉じる', closeDialog)); dialog.append(dialogHead, detail); dialog.hidden = true; global.document.body.append(dialog);
    const canvas = global.document.getElementById('planner-map');
    let mapCaption = global.document.getElementById('lg-map-caption');
    if (!mapCaption && canvas) { mapCaption = el('div', { id: 'lg-map-caption', class: 'lg-map-caption' }); canvas.parentElement.insertAdjacentElement('beforebegin', mapCaption); }
    let mapCaptionCheck;
    if (mapCaption) {
      mapCaption.replaceChildren(); const label = el('label'); mapCaptionCheck = el('input', { type: 'checkbox' }); mapCaptionCheck.checked = enabled;
      label.append(mapCaptionCheck, global.document.createTextNode('実MPの参考位置を表示（青緑の丸）'));
      mapCaption.append(label, button('施設・実MP・写真を見る', openHome), note('中間市の初期213地点は計算した仮配置です。実MPは別のレイヤーで表示し、配置の計算には加えません。'));
      mapCaptionCheck.addEventListener('change', () => { enabled = mapCaptionCheck.checked; mapCheck.checked = enabled; draw(); });
    }
    ui = { host, heading, status: statusNode, summary, source, refresh: refreshButton, search, searchCount, choices, facility, candidates: candidatesHost, nearby: nearbyHost, plans, mapCheck, mapCaption, dialog, detailTitle, detail };
    search.addEventListener('input', renderChoices); mapCheck.addEventListener('change', () => { enabled = mapCheck.checked; if (mapCaptionCheck) mapCaptionCheck.checked = enabled; draw(); });
    dialog.addEventListener('cancel', e => { e.preventDefault(); closeDialog(); });
    global.document.querySelectorAll('[data-landmark-open]').forEach(b => b.addEventListener('click', openHome));
    global.addEventListener('resize', () => draw());
    global.document.addEventListener('noriba-pilot-region-changed', () => { lastDraw = null; for (const marker of markers.values()) marker.hidden = true; if (data) renderPlans(); });
    global.document.addEventListener('noriba-pilot-work-changed', () => { if (data) renderPlans(); });
    return true;
  }
  function refresh() {
    if (!ui) return Promise.resolve(false);
    if (refreshing) return refreshing;
    closeDialog(); data = null; selectedStop = '';
    for (const marker of markers.values()) marker.remove(); markers.clear();
    for (const node of [ui.facility, ui.candidates, ui.nearby, ui.plans, ui.choices]) node.replaceChildren();
    ui.summary.textContent = '公開収録データを確認中'; ui.source.textContent = ''; ui.searchCount.textContent = '';
    ui.refresh.disabled = true; ui.search.disabled = true; status('最新の公開収録データを読み込んでいます…');
    refreshing = (async () => {
      try {
        data = await fetchData(); if (!data.facilities.some(f => f.id === selection)) selection = data.facilities[0] && data.facilities[0].id;
        const withPhoto = data.stops.filter(s => s.photos.length).length, withVideo = data.stops.filter(s => s.videos.length).length, located = data.stops.filter(point).length;
        ui.summary.textContent = '応募版の実MP ' + data.stops.length + '地点 ／ 座標 ' + located + '地点 ／ 写真 ' + withPhoto + '地点 ／ 公開動画リンク ' + withVideo + '地点 ／ 施設 ' + data.facilities.length + '件';
        status('台帳更新：' + (text(data.updatedAt) || '未記録') + '。実MPの資料と、配置検討の初期213仮配置は別のデータです。');
        ui.source.textContent = text(data.sourceNote);
        renderChoices(); renderFacility(); if (api.publicWaitingMap) api.publicWaitingMap.refresh(); return true;
      } catch (error) { ui.summary.textContent = '公開収録データは未読込です'; status((error.name === 'AbortError' ? '公開データの読込が時間内に完了しませんでした。' : error.message) + '「公開収録データを更新」で再試行してください。', true); return false; }
      finally { ui.refresh.disabled = false; ui.search.disabled = !data; refreshing = null; }
    })(); return refreshing;
  }
  function init(planner) {
    if (loading) return loading; api = planner; if (!mount()) return Promise.resolve(false);
    loading = refresh(); return loading;
  }
  const exported = Object.freeze({ init, refresh, draw, validate, distance, nearby, candidates, safeURL, planDistances, point });
  global.LandmarkGuide = exported; if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);

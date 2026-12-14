(function (global) {
  'use strict';
  const MAX_BYTES = 2 * 1024 * 1024;
  let api, ui, data, active = false, loading = null, failure = '', mode = 'facilities', query = '', selectedFacilityId = '', selectedStopId = '', lastDraw, overlay, marker, focusRevision = 0;
  const rows = value => Array.isArray(value) ? value : [];
  const isPoint = p => !!p && typeof p.lat === 'number' && typeof p.lon === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  function filterRows(items, value) {
    const needle = String(value || '').normalize('NFKC').trim().toLocaleLowerCase('ja-JP');
    return rows(items).filter(item => !needle || [item.id, item.name, item.address, item.category, ...rows(item.aliases)].join(' ').normalize('NFKC').toLocaleLowerCase('ja-JP').includes(needle));
  }
  function facilitySymbol(facility) { return /学校/.test(String(facility && facility.category || '')) ? '文' : ''; }
  function focusBounds(points) {
    const usable = rows(points).filter(p => isPoint(p) && !p.excludeFromNearby);
    if (!usable.length) return null;
    const west = Math.min(...usable.map(p => p.lon)), east = Math.max(...usable.map(p => p.lon));
    const south = Math.min(...usable.map(p => p.lat)), north = Math.max(...usable.map(p => p.lat));
    const centreLat = (south + north) / 2, longitudeFactor = Math.max(.01, Math.cos(centreLat * Math.PI / 180));
    const padLat = Math.max((north - south) * .25, 160 / 111320);
    const padLon = Math.max((east - west) * .25, 160 / (111320 * longitudeFactor));
    return [Math.max(-180, west - padLon), Math.max(-90, south - padLat), Math.min(180, east + padLon), Math.min(90, north + padLat)];
  }
  function element(tag, attrs, content) {
    const node = global.document.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) node.setAttribute(name, String(value));
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function button(label, handler, attrs) {
    const node = element('button', {type: 'button', class: 'nf-button', ...attrs}, label);
    node.addEventListener('click', handler); return node;
  }
  function note(content, warning) { return element('p', {class: warning ? 'nf-note nf-warning' : 'nf-note'}, content); }
  function facility() { return data && data.facilities.find(f => f.id === selectedFacilityId); }
  function stop() { return data && data.stops.find(s => s.id === selectedStopId); }
  function setStatus(content, error) {
    if (!ui) return;
    ui.status.textContent = content || ''; ui.status.setAttribute('role', error ? 'alert' : 'status');
  }
  function syncGuideSelection() {
    if (global.LandmarkGuide && typeof global.LandmarkGuide.setMapSelection === 'function') global.LandmarkGuide.setMapSelection({facilityId: selectedFacilityId, stopId: selectedStopId});
  }
  function measuredCandidates(f) {
    if (!f || !data || !global.LandmarkGuide) return [];
    const named = global.LandmarkGuide.candidates(f, data.stops);
    return named.length ? named : global.LandmarkGuide.nearby(f, data.stops, 5);
  }
  async function focusLocation(target, context) {
    if (!isPoint(target) || target.excludeFromNearby) return;
    const revision = ++focusRevision;
    try {
      if (api.getRegionSummary().key !== 'nakama') {
        const changed = await api.setRegion('nakama');
        if (changed === false || api.getRegionSummary().key !== 'nakama') throw Error('中間市へ切り替えられませんでした。入力中の内容を確認してください。');
      }
      if (revision !== focusRevision || !active) return;
      const bounds = focusBounds([target, ...rows(context)]);
      if (api.expansion && typeof api.expansion.action === 'function') {
        const result = await api.expansion.action('fitBounds', {bounds});
        if (result && result.ok === false) throw Error(result.reason || '地図を移動できませんでした。');
      } else if (!api.publicWaitingMap || !api.publicWaitingMap.focusReference(target.lon, target.lat)) {
        throw Error('地図を移動できませんでした。');
      }
      syncGuideSelection();
      if (api.publicWaitingMap) api.publicWaitingMap.refresh();
      setStatus('地図に「' + target.name + '」の登録位置を表示しました。');
    } catch (error) {
      if (revision === focusRevision) setStatus(error.message || '地図を移動できませんでした。', true);
    }
  }
  function updateSummary() {
    const f = facility(), s = stop();
    ui.summaryLabel.textContent = f ? f.name : s ? 'MP ' + s.id + ' ' + s.name : '施設から探す';
    ui.summary.classList.toggle('nf-has-selection', !!(f || s));
    ui.clear.hidden = !(f || s);
  }
  function selectFacility(id) {
    const f = data && data.facilities.find(item => item.id === id); if (!f) return;
    ++focusRevision; selectedFacilityId = id; selectedStopId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw();
    const selectedRow = ui.rowButtons.get(id); if (selectedRow) selectedRow.focus({preventScroll: true});
    if (isPoint(f)) focusLocation(f, measuredCandidates(f).map(item => item.stop).filter(Boolean));
    else setStatus('「' + f.name + '」は位置確認待ちです。施設の地図表示と距離計算は行いません。候補MPの写真は確認できます。');
  }
  function selectStop(id, preserveFacility) {
    const s = data && data.stops.find(item => item.id === id); if (!s) return;
    ++focusRevision; selectedStopId = id; if (!preserveFacility) selectedFacilityId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw();
    const selectedRow = ui.rowButtons.get(id); if (selectedRow) selectedRow.focus({preventScroll: true});
    if (isPoint(s) && !s.excludeFromNearby) focusLocation(s, preserveFacility && isPoint(facility()) ? [facility()] : []);
    else setStatus('このMPは位置の確認が必要です。現地写真を確認してください。');
  }
  function clearSelection() {
    ++focusRevision; selectedFacilityId = ''; selectedStopId = '';
    renderList(); renderSelection(); updateSummary(); syncGuideSelection(); draw(); setStatus('施設・MPの選択を解除しました。');
  }
  async function openPhoto(id, trigger) {
    if (!global.LandmarkGuide) { setStatus('写真表示を準備できませんでした。ページを読み込み直してください。', true); return; }
    try {
      let ready = await global.LandmarkGuide.init(api);
      if (!ready) ready = await global.LandmarkGuide.refresh();
      if (!ready) throw Error('写真の公開データを読み込めませんでした。');
      global.LandmarkGuide.showStop(id, trigger);
    } catch (error) { setStatus(error.message || '写真を表示できませんでした。', true); }
  }
  function stopCard(item, candidate) {
    const s = item.stop, card = element('article', {class: 'nf-stop-card', 'data-nf-card': item.id});
    if (s && selectedStopId === s.id) card.classList.add('nf-stop-selected');
    card.append(element('h4', {}, 'MP ' + item.id + (s ? ' ' + s.name : '')));
    if (!s) { card.append(note('公開台帳に未収録です。写真・距離は表示できません。', true)); return card; }
    if (candidate) card.append(note('直線距離 ' + (item.distanceM == null ? '未算出' : Math.round(item.distanceM).toLocaleString('ja-JP') + ' m')));
    if (s.excludeFromNearby || s.positionNote) card.append(note(s.positionNote || s.note || '位置の再確認が必要です。', true));
    const photo = rows(s.photos)[0], photoURL = photo && global.LandmarkGuide.safeURL(photo.url, 'photo', s.id);
    if (photoURL) {
      const image = element('img', {class: 'nf-photo-preview', src: photoURL, alt: 'MP ' + s.id + ' ' + s.name + 'の現地写真', loading: 'lazy'});
      image.addEventListener('error', () => { image.hidden = true; }, {once: true});
      card.append(image);
    }
    const actions = element('div', {class: 'nf-card-actions'});
    const photos = button('写真 ' + rows(s.photos).length + '枚を見る', () => openPhoto(s.id, photos), {'data-nf-photo': s.id});
    actions.append(photos);
    if (isPoint(s) && !s.excludeFromNearby) actions.append(button('地図で見る', () => selectStop(s.id, !!facility()), {'data-nf-locate-stop': s.id}));
    card.append(actions); return card;
  }
  function renderSelection() {
    if (!ui) return;
    ui.selection.replaceChildren();
    const f = facility(), s = stop();
    if (!f && !s) { ui.selection.append(note('一覧で施設を選ぶと、地図と周辺MPの写真を確認できます。')); return; }
    if (!f && s) {
      ui.selection.append(element('h3', {}, '選択中のMP'), stopCard({id: s.id, stop: s}, false));
      return;
    }
    ui.selection.append(element('h3', {}, f.name), note(f.address || '住所未収録'));
    if (!isPoint(f)) ui.selection.append(note('施設の位置確認待ち。施設マーカーと距離順は表示しません。', true));
    else ui.selection.append(note(f.pointStatus === 'entrance-confirmed' ? '確認済み入口の位置' : '施設代表点。入口・校門の位置は未確認です。'));
    if (f.note) ui.selection.append(note(f.note, true));
    const named = rows(f.candidateMpIds).length > 0, choices = measuredCandidates(f);
    ui.selection.append(element('h4', {class: 'nf-candidate-heading'}, named ? '周辺MPの確認候補' : '直線距離が近いMP'));
    ui.selection.append(note(named ? '事前調査の候補です。入口からの最寄りを確定した一覧ではありません。' : '位置を比較できる登録済みMPを直線距離順に表示します。'));
    if (!choices.length) ui.selection.append(note('位置を確認できる候補MPはありません。'));
    for (const item of choices) ui.selection.append(stopCard(item, true));
    ui.selection.append(note('直線距離は徒歩経路・歩行時間を表しません。写真は撮影時点の状況です。'));
  }
  function renderList() {
    if (!ui) return;
    const items = data ? mode === 'facilities' ? data.facilities : data.stops : [];
    const shown = filterRows(items, query);
    ui.list.replaceChildren(); ui.rowButtons = new Map();
    ui.count.textContent = data ? shown.length + '件表示 / ' + items.length + (mode === 'facilities' ? '施設（座標あり ' + data.facilities.filter(isPoint).length + '件）' : '地点') : '';
    for (const item of shown) {
      const selected = mode === 'facilities' ? item.id === selectedFacilityId : item.id === selectedStopId;
      const row = element('li'), attrs = {class: 'nf-list-button', 'aria-pressed': selected};
      attrs[mode === 'facilities' ? 'data-nf-facility' : 'data-nf-stop'] = item.id;
      const action = button('', () => mode === 'facilities' ? selectFacility(item.id) : selectStop(item.id, false), attrs);
      if (mode === 'facilities' && facilitySymbol(item)) action.append(element('span', {class: 'nf-list-symbol', 'aria-hidden': 'true'}, facilitySymbol(item)));
      const label = element('span', {class: 'nf-list-label'}, (mode === 'stops' ? 'MP ' + item.id + ' ' : '') + item.name);
      label.append(element('small', {}, mode === 'facilities' ? (item.category || '施設') + (isPoint(item) ? '' : ' / 位置確認待ち') : '写真 ' + rows(item.photos).length + '枚'));
      action.append(label); if (selected) action.append(element('span', {class: 'nf-selected-badge'}, '選択中'));
      ui.rowButtons.set(item.id, action); row.append(action); ui.list.append(row);
    }
    if (data && !shown.length) ui.list.append(element('li', {class: 'nf-no-result'}, '一致するものがありません。短い名前やMP番号でも検索できます。'));
  }
  function changeMode(next) {
    mode = next; query = ''; ui.search.value = '';
    ui.search.placeholder = mode === 'facilities' ? '施設名・住所・旧名' : 'MP番号・乗り場名';
    ui.searchLabel.textContent = mode === 'facilities' ? '施設を検索' : 'MPを検索';
    ui.modeFacilities.setAttribute('aria-pressed', mode === 'facilities');
    ui.modeStops.setAttribute('aria-pressed', mode === 'stops');
    renderList(); ui.search.focus();
  }
  function draw(context) {
    if (context) lastDraw = context;
    if (!ui || !lastDraw) return;
    const canvas = global.document.getElementById('planner-map');
    if (!canvas || !canvas.parentElement) return;
    if (!overlay) {
      overlay = element('div', {class: 'nf-map-overlay', 'aria-label': '選択した施設'});
      marker = button('', () => { ui.panel.open = true; ui.selection.scrollIntoView({block: 'nearest'}); ui.selection.focus({preventScroll: true}); }, {class: 'nf-facility-marker'});
      overlay.append(marker); canvas.parentElement.append(overlay);
    }
    const f = facility(), {map, xy, region} = lastDraw;
    if(ui&&ui.host)ui.host.style.setProperty('--nf-map-height',canvas.getBoundingClientRect().height+'px');
    overlay.hidden = !active || !f || !isPoint(f) || !region || region.key !== 'nakama';
    if (overlay.hidden) return;
    const box = canvas.getBoundingClientRect(), parent = canvas.parentElement.getBoundingClientRect();
    Object.assign(overlay.style, {left: box.left - parent.left - canvas.parentElement.clientLeft + 'px', top: box.top - parent.top - canvas.parentElement.clientTop + 'px', width: box.width + 'px', height: box.height + 'px'});
    const position = xy(f);
    marker.hidden = !Array.isArray(position) || !position.every(Number.isFinite) || map.width <= 0 || map.height <= 0 || position[0] < 0 || position[1] < 0 || position[0] > map.width || position[1] > map.height;
    if (marker.hidden) return;
    marker.replaceChildren();
    if (facilitySymbol(f)) marker.append(element('span', {class: 'nf-marker-symbol', 'aria-hidden': 'true'}, facilitySymbol(f)));
    marker.append(element('span', {}, f.name)); marker.setAttribute('aria-label', '選択中の施設 ' + f.name + '。一覧と周辺MPを開く');
    marker.style.left = position[0] * box.width / map.width + 'px'; marker.style.top = position[1] * box.height / map.height + 'px';
  }
  function setActive(value) {
    active = !!value;
    if (ui) ui.host.hidden = !active;
    if (active && data) syncGuideSelection();
    if (!active && overlay) overlay.hidden = true;
    draw();
    return active;
  }
  async function fetchCatalog() {
    const controller = new AbortController(), timeout = global.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await global.fetch('./public-data/udc2026.json', {credentials: 'omit', cache: 'no-cache', signal: controller.signal});
      if (!response.ok) throw Error('公開データを読み込めませんでした（' + response.status + '）。');
      if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      const content = await response.text();
      if (new TextEncoder().encode(content).length > MAX_BYTES) throw Error('公開データのサイズが大きすぎます。');
      if (!global.LandmarkGuide) throw Error('施設・写真表示の部品を読み込めませんでした。');
      return global.LandmarkGuide.validate(JSON.parse(content));
    } finally { global.clearTimeout(timeout); }
  }
  function reload() {
    if (loading) return loading;
    failure = ''; data = null; ++focusRevision;
    ui.retry.hidden = true; ui.search.disabled = true;
    setStatus('施設と実MPの公開データを読み込んでいます…');
    renderList(); renderSelection(); draw();
    loading = (async () => {
      try {
        const loaded = await fetchCatalog();
        const ready = await global.LandmarkGuide.init(api);
        if (!ready && !await global.LandmarkGuide.refresh()) throw Error('写真表示の公開データを準備できませんでした。');
        data = loaded;
        if (!data.facilities.some(f => f.id === selectedFacilityId)) selectedFacilityId = '';
        if (!data.stops.some(s => s.id === selectedStopId)) selectedStopId = '';
        renderList(); renderSelection(); updateSummary(); if (active) syncGuideSelection(); draw();
        setStatus('施設 ' + data.facilities.length + '件 / 実MP ' + data.stops.length + '地点 / 写真 ' + data.stops.reduce((total, s) => total + rows(s.photos).length, 0) + '枚');
        return true;
      } catch (error) {
        failure = error.name === 'AbortError' ? '公開データの読込が時間内に完了しませんでした。' : error.message || '公開データを読み込めませんでした。';
        setStatus(failure + '「再読込」でお試しください。', true); ui.retry.hidden = false;
        return false;
      } finally { ui.search.disabled = !data; loading = null; }
    })();
    return loading;
  }
  function init(planner, options) {
    if (ui) return loading || Promise.resolve(!!data);
    api = planner;
    const host = options && options.host;
    if (!host || !global.document) return Promise.resolve(false);
    host.classList.add('nf-host'); host.hidden = !active;
    const panel = element('details', {id: 'nf-workspace', class: 'nf-panel'});
    const summary = element('summary', {class: 'nf-summary'}), summaryLabel = element('span', {class: 'nf-summary-label'}, '施設から探す');
    summary.append(element('span', {class: 'nf-search-icon', 'aria-hidden': 'true'}, '⌕'), summaryLabel);
    const body = element('div', {class: 'nf-panel-body'});
    const heading = element('div', {class: 'nf-panel-heading'});
    heading.append(element('strong', {}, '施設・実MPを探す'), button('一覧を閉じる', () => { panel.open = false; summary.focus(); }, {class: 'nf-close', 'aria-label': '施設・MPの一覧を閉じる'}));
    const modeControls = element('div', {class: 'nf-modes', role: 'group', 'aria-label': '検索するデータ'});
    const modeFacilities = button('施設一覧', () => changeMode('facilities'), {'data-nf-mode': 'facilities', 'aria-pressed': 'true'});
    const modeStops = button('実MP一覧', () => changeMode('stops'), {'data-nf-mode': 'stops', 'aria-pressed': 'false'});
    modeControls.append(modeFacilities, modeStops);
    const label = element('label', {class: 'nf-search-label', for: 'nf-search'}), searchLabel = element('span', {}, '施設を検索');
    const search = element('input', {id: 'nf-search', type: 'search', placeholder: '施設名・住所・旧名', autocomplete: 'off'});
    label.append(searchLabel, search);
    const count = element('p', {class: 'nf-count', 'aria-live': 'polite'}), list = element('ul', {class: 'nf-list', 'aria-label': '検索結果'});
    const status = element('p', {id: 'nf-status', class: 'nf-status', role: 'status', 'aria-live': 'polite'});
    const retry = button('再読込', reload, {id: 'nf-retry'}); retry.hidden = true;
    const clear = button('選択を解除', clearSelection, {id: 'nf-clear'}); clear.hidden = true;
    const selection = element('section', {id: 'nf-selection', class: 'nf-selection', tabindex: '-1', 'aria-label': '選択した施設とMP'});
    body.append(heading, modeControls, label, count, list, clear, selection, status, retry); panel.append(summary, body); host.append(panel);
    ui = {host, panel, summary, summaryLabel, modeFacilities, modeStops, searchLabel, search, count, list, clear, selection, status, retry};
    search.addEventListener('input', () => { query = search.value; renderList(); });
    global.addEventListener('resize', () => draw());
    global.document.addEventListener('noriba-pilot-region-changed', () => { lastDraw = null; if (overlay) overlay.hidden = true; });
    return reload();
  }
  function getState() {
    return {active, loaded: !!data, loading: !!loading, error: failure, mode, query, selectedFacilityId, selectedStopId, panelOpen: !!(ui && ui.panel.open), facilityCount: data ? data.facilities.length : 0, locatedFacilityCount: data ? data.facilities.filter(isPoint).length : 0, stopCount: data ? data.stops.length : 0, photoCount: data ? data.stops.reduce((n, s) => n + rows(s.photos).length, 0) : 0};
  }
  const exported = Object.freeze({init, setActive, draw, getState, testing: Object.freeze({filterRows, focusBounds, facilitySymbol, isPoint})});
  global.NoribaFacilities = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);

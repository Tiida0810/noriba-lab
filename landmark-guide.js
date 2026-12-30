(function (global) {
  'use strict';
  const MAX_BYTES = 2 * 1024 * 1024;
  let api, data, ui, selection, selectedStop = '', lastDraw, overlay, enabled = true, loading, refreshing, comparisonBackup, savedWorkSignature = '', comparisonBusy = false;
  const markers = new Map();
  let comparisonData = null, comparisonDataRequest = null;
  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value : '';
  function point(value) { return !!value && typeof value.lat === 'number' && typeof value.lon === 'number' && Number.isFinite(value.lat) && Number.isFinite(value.lon) && Math.abs(value.lat) <= 90 && Math.abs(value.lon) <= 180; }
  function distance(a, b) {
    if (!point(a) || !point(b)) return null;
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }
  function safeURL(raw, kind, stopId) {
    if (typeof raw !== 'string' || raw.length > 3000 || /[\u0000-\u0020\u007f\\]/.test(raw)) return '';
    const origin = global.location && /^https?:$/.test(global.location.protocol) ? global.location.href : 'https://noriba.invalid/noriba-lab/';
    try {
      const url = new URL(raw, origin);
      if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return '';
      if (kind === 'photo') {
        const base = new URL('public-data/photos/', origin);
        if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.search || url.hash) return '';
        const filename = url.pathname.slice(base.pathname.length).match(/^(\d{3})(?:-(?:0[2-9]|[1-9]\d))?\.(jpe?g|png|webp)$/i);
        if (!filename || (stopId != null && filename[1] !== String(stopId))) return '';
      } else if (kind === 'video') {
        if (url.protocol !== 'https:' || !['www.youtube.com', 'youtube.com', 'youtu.be'].includes(url.hostname)) return '';
        if (url.hostname === 'youtu.be' ? !/^\/[A-Za-z0-9_-]{11}$/.test(url.pathname) : !(/^\/(watch|shorts\/[A-Za-z0-9_-]{11})$/.test(url.pathname) && (url.pathname !== '/watch' || /^[A-Za-z0-9_-]{11}$/.test(url.searchParams.get('v') || '')))) return '';
      } else if (url.protocol !== 'https:') return '';
      return url.href;
    } catch (_) { return ''; }
  }
  function publicElevation(stop) {
    if (!stop || stop.elevationM == null) return null;
    if (typeof stop.elevationM !== 'number' || !Number.isFinite(stop.elevationM) || stop.elevationM < -500 || stop.elevationM > 10000) throw Error('実MPの標高を確認してください。');
    for (const key of ['elevationSource', 'elevationBasis']) if (stop[key] != null && (typeof stop[key] !== 'string' || stop[key].length > 900 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(stop[key]))) throw Error('実MPの標高の出典を確認してください。');
    return stop.elevationM;
  }
  function elevationNote(stop) {
    const z = publicElevation(stop);
    return z === null ? '' : '参考標高 ' + z + 'm ／ ' + (text(stop.elevationSource) || '出典未記載') + ' ／ ' + (text(stop.elevationBasis) || '登録座標に対応する参考値。測量値ではありません。');
  }
  function supplementCandidateElevation(candidate, bundle, municipalityKey) {
    const link = candidate && candidate.fieldRegistryLink;
    if (municipalityKey !== 'nakama' || !candidate || candidate.z != null || candidate.source !== 'field_registry_coordinate' || !link || link.municipality !== '中間市' || link.service !== 'のるーとなかま') return candidate;
    const key = JSON.stringify([link.municipality, link.service, link.mpId]);
    if (link.key !== key || !String(candidate.id).startsWith('field-' + registryHash(key))) return candidate;
    const stop = list(bundle && bundle.stops).find(s => s.id === link.mpId), original = candidate.originalCoordinate;
    if (!stop || stop.excludeFromNearby || stop.locationReviewRequired || !point(stop) || !original || candidate.lat !== stop.lat || candidate.lon !== stop.lon || original.lat !== stop.lat || original.lon !== stop.lon) return candidate;
    const z = publicElevation(stop); if (z === null) return candidate;
    return { ...candidate, z, fieldRegistryLink: { ...link, elevationM: z, elevationSource: text(stop.elevationSource), elevationBasis: text(stop.elevationBasis) } };
  }
  function supplementScenarioElevations(scenarios, bundle, municipalityKey) {
    return scenarios.map(s => ({ ...s, customStops: list(s.customStops).map(p => supplementCandidateElevation(p, bundle, municipalityKey)) }));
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
    unique(raw.stops, '実MP'); unique(raw.facilities, '施設'); raw.stops.forEach(publicElevation);
    return { ...raw, stops: raw.stops.map(s => ({ ...s, photos: list(s.photos).filter(p => p && safeURL(p.url, 'photo', s.id)), videos: list(s.videos).filter(v => v && safeURL(v.url, 'video')) })), facilities: raw.facilities.map(f => ({ ...f, aliases: list(f.aliases).filter(a => typeof a === 'string'), candidateMpIds: list(f.candidateMpIds).map(String) })) };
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
  function workSignature(work) { const copy = JSON.parse(JSON.stringify(work)); delete copy.exportedAt; delete copy.viewPreferences; delete copy.selectedScenario; return JSON.stringify(copy); }
  function registryHash(value) { let a = 2166136261, b = 5381; for (let i = 0; i < value.length; i++) { a = Math.imul(a ^ value.charCodeAt(i), 16777619) >>> 0; b = (Math.imul(b, 33) ^ value.charCodeAt(i)) >>> 0; } return a.toString(16) + '-' + b.toString(16); }
  function comparisonInputs(bundle) {
    const verified = validate(bundle), stops = verified.stops.filter(s => point(s) && !s.excludeFromNearby);
    if (!stops.length) throw Error('比較に使える実MPの座標がありません。');
    const points = stops.map(stop => {
      const link = { municipality: '中間市', service: 'のるーとなかま', mpId: stop.id, coordinateBasis: ('応募版の公開台帳 ' + text(verified.updatedAt) + '／' + text(stop.coordinateBasis) + (text(stop.positionNote) ? '／' + text(stop.positionNote) : '')).slice(0, 1000) };
      link.key = JSON.stringify([link.municipality, link.service, link.mpId]);
      const z = publicElevation(stop); if (z !== null) Object.assign(link, { elevationM: z, elevationSource: text(stop.elevationSource), elevationBasis: text(stop.elevationBasis) });
      return { id: 'field-' + registryHash(link.key), name: ('MP ' + stop.id + ' ' + stop.name).slice(0, 120), lat: stop.lat, lon: stop.lon, z, active: true, source: 'field_registry_coordinate', originalCoordinate: { lat: stop.lat, lon: stop.lon }, projectionOffsetM: null, placementBasis: 'registered_coordinate_unprojected', fieldRegistryLink: link };
    });
    return { verified, stops, points };
  }
  function comparisonScenarios(points) {
    return ['A', 'B', 'C'].map((id, i) => ({ id, label: i ? '実位置' + points.length + '地点から検討する案' : '登録済み実MP ' + points.length + '地点の基準案', activeStopIds: [], customStops: JSON.parse(JSON.stringify(points)) }));
  }
  function initialComparisonScenarios(bundle) {
    const { verified, points } = comparisonInputs(bundle);
    // A new Nakama workspace must never silently start with a partial or virtual baseline.
    if (verified.totalPlanned !== 213 || verified.stops.length !== 213 || points.length !== 213) throw Error('中間市の登録済み実MP213地点を確認できません。公開データを更新してから、もう一度開いてください。');
    return comparisonScenarios(points);
  }
  async function createInitialComparisonWork(before) {
    const bundle = await loadComparisonData();
    initialComparisonScenarios(bundle);
    return comparisonWork(before, bundle);
  }
  function comparisonWork(before, bundle) {
    if (!before || before.schemaVersion !== 13 || before.municipalityKey !== 'nakama') throw Error('中間市の作業を開いてから比較を開始してください。');
    const { verified, stops, points } = comparisonInputs(bundle);
    const work = JSON.parse(JSON.stringify(before));
    work.scenarios = comparisonScenarios(points);
    work.selectedScenario = 0; work.parameters.uphillWeight = 0; work.evaluationMode = 'mp';
    work.learningRecord = null; work.decisionNote = null; work.recordKinds = []; work.countPlanning = null;
    if (work.expansionWork) work.expansionWork.workflow = null;
    if (work.accessPolicy) { work.accessPolicy.coverage = 'partial'; work.accessPolicy.coverageFingerprint = null; }
    work.accessPolicyPending = false; work.accessDraft = null;
    work.notice = (stops.length === verified.totalPlanned ? '登録済み実MP' + stops.length + '地点の配置比較。' : '登録済み実MPのみの部分的な配置比較。') + '元座標を保持し、登録座標の参考標高がある実MPは計算に使用します。測量値ではありません。未取得の標高は欠測を維持します。徒歩経路、停車・横断の安全性、現在の運行状況の確認とは別です。';
    return work;
  }
  async function comparisonContext() {
    if (!api.publicMpComparison) throw Error('比較開始の部品を読み込めません。ページを更新してください。');
    api.publicMpComparison.assertReady(); await ensureRegion(); api.publicMpComparison.assertReady();
    return api.getState();
  }
  async function saveComparisonWork() {
    try {
      const current = await comparisonContext();
      api.expansion.downloadFile(comparisonBackup ? '実位置で編集中の比較作業.json' : '実位置比較の開始前の作業.json', JSON.stringify(current, null, 2));
      savedWorkSignature = workSignature(current); status('作業JSONの保存リンクを作成しました。端末にできたファイルを確認してください。');
    } catch (e) { status(e.message, true); }
  }
  async function startComparison() {
    if (comparisonBusy || comparisonBackup || !data) return;
    comparisonBusy = true; renderComparison();
    try {
      const before = await comparisonContext();
      if (api.getEditState().dirty && savedWorkSignature !== workSignature(before)) throw Error('現在の中間市の作業に未保存の変更があります。「開始前の作業JSONを保存」を押してから開始してください。');
      const next = comparisonWork(before, data);
      comparisonBackup = before;
      await api.publicMpComparison.apply(next, before);
      savedWorkSignature = '';
      status('登録済み実位置 ' + next.scenarios[0].customStops.length + '地点をA・B・C案へ反映しました。開始前の作業は、このページを閉じるまで復元できます。');
      const result = api.workspace.navigate('compare', { audience: 'municipal' });
      if (result && result.ok === false) status(result.reason, true);
    } catch (e) {
      if (comparisonBackup) { try { if (workSignature(api.getState()) === workSignature(comparisonBackup)) comparisonBackup = null; } catch (_) { /* Keep the recovery snapshot if the state cannot be read. */ } }
      status(e.message + (comparisonBackup ? ' 開始前の作業を保管しています。保存・復元ボタンを利用できます。' : ''), true);
    }
    finally { comparisonBusy = false; renderComparison(); renderPlans(); }
  }
  async function restoreComparison() {
    if (comparisonBusy || !comparisonBackup) return;
    comparisonBusy = true; renderComparison();
    try {
      const current = await comparisonContext();
      if (api.getEditState().dirty && savedWorkSignature !== workSignature(current)) throw Error('現在の比較作業を残すため「現在の比較作業JSONを保存」を押してから復元してください。');
      await api.publicMpComparison.apply(comparisonBackup, current);
      comparisonBackup = null; savedWorkSignature = ''; status('実位置比較を始める前の中間市の作業へ戻しました。');
    } catch (e) { status(e.message, true); }
    finally { comparisonBusy = false; renderComparison(); renderPlans(); }
  }
  function renderComparison() {
    if (!ui) return;
    const count = data ? data.stops.filter(s => point(s) && !s.excludeFromNearby).length : 0;
    ui.startComparison.textContent = '取得済み' + count + '地点の位置で比較を開始';
    ui.startComparison.disabled = !count || comparisonBusy || !!comparisonBackup;
    ui.saveComparison.disabled = comparisonBusy;
    ui.saveComparison.textContent = comparisonBackup ? '現在の比較作業JSONを保存' : '開始前の作業JSONを保存';
    ui.restoreComparison.hidden = !comparisonBackup; ui.restoreComparison.disabled = comparisonBusy;
    const total = data && Number.isInteger(data.totalPlanned) ? data.totalPlanned : null;
    const remaining = total === null ? '' : ' 全' + total + '地点のうち比較位置未収録・除外 ' + Math.max(0, total - count) + '地点。';
    ui.comparisonNote.textContent = 'A・B・C案を同じ登録済み実MPから始めます。初期213仮配置は計算対象から外して保管します。位置を道路上へ移さず、登録座標の参考標高を使用し、上り重み0の道路距離で開始します。未取得の標高は欠測のままです。道路への接続範囲外は未評価です。' + remaining + '市全体の現況評価ではありません。';
    if (ui.comparisonBanner) {
      let summary; try { summary = api.getRegionSummary(); } catch (_) { return; }
      const included = summary.key === 'nakama' ? list(summary.scenarios).map(s => list(s.customStops).filter(p => p.active !== false && p.source === 'field_registry_coordinate').length) : [];
      ui.comparisonBanner.hidden = !included.some(Boolean);
      ui.comparisonBannerText.textContent = '台帳由来の位置を計算に使用：' + included.map((n, i) => String.fromCharCode(65 + i) + '案 ' + n + '地点').join(' ／ ') + '。位置の出典は各候補の台帳対応情報に保持します。標高欠測の接続は上り重みが0より大きい場合に未評価になります。' + remaining + '市全体の現況評価ではなく、登録範囲での比較です。';
    }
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
    if (stop.videos.length) {
      const section = el('section', { class: 'lg-videos', 'aria-label': '乗り場の動画' });
      section.append(el('h3', {}, '動画で確認する'), note('YouTubeを別の画面で開きます。通信が必要です。'));
      for (const video of stop.videos) {
        const a = link(text(video.title) || 'MP ' + stop.id + ' の公開動画を見る', video.url, 'video');
        if (!a) continue;
        section.append(a);
        if (/^\d{1,3}:[0-5]\d$/.test(video.chapter || '')) {
          const [minutes, seconds] = video.chapter.split(':').map(Number);
          const url = new URL(safeURL(video.url, 'video'));
          url.searchParams.set('t', (minutes * 60 + seconds) + 's');
          section.append(link('この乗り場から再生（' + video.chapter + '）', url.href, 'video'));
        }
      }
      if (data.reservationGuide) {
        const guide = link('LINE予約のやり方を見る', data.reservationGuide.url, 'video');
        if (guide) section.append(guide);
      }
      host.append(section);
    } else host.append(note('このMPの公開動画リンクは未収録です。'));
    if (!stop.photos.length) host.append(note('このMPの写真は応募版に未収録です。'));
    for (const photo of stop.photos) {
      const figure = el('figure', { class: 'lg-photo' });
      const image = el('img', { src: safeURL(photo.url, 'photo', stop.id), alt: text(photo.caption) || stop.id + ' ' + stop.name + 'の現地写真', loading: 'lazy' });
      image.addEventListener('error', () => { image.hidden = true; figure.append(note('写真を読み込めませんでした。接続を確認して開き直してください。')); }, { once: true });
      figure.append(image, el('figcaption', {}, (text(photo.caption) || '現地の状況') + ' ／ 撮影日：' + (text(photo.photographedAt) || '未確認'))); host.append(figure);
    }

    host.append(note('写真・動画は撮影時点の記録です。待つ場所の現在の状況、進入できる入口、横断箇所は別に確認してください。'));
    const dl = el('dl', { class: 'lg-facts' });
    for (const [key, value] of [['位置の確認', text(stop.positionStatus) || '未確認'], ['座標の根拠', text(stop.coordinateBasis) || '未記録'], ['参考座標', point(stop) ? stop.lat.toFixed(6) + ', ' + stop.lon.toFixed(6) : '未収録'], ['取得記録', text(stop.acquiredAt) || '未記録'], ['写真原本', stop.photoAvailable ? '所持（応募版の写真収録とは別集計）' : '未確認'], ['動画原本', stop.videoAvailable ? '所持（公開動画リンクとは別集計）' : '未確認']]) dl.append(el('dt', {}, key), el('dd', {}, value));
    host.append(dl); if (text(stop.note)) host.append(el('p', { class: 'lg-caution' }, stop.note));
  }
  function showStop(id, trigger) {
    if (!data) return;
    const stop = data.stops.find(s => s.id === id); if (!stop) return;
    selectedStop = id; ui.detailTitle.textContent = '実MP ' + stop.id + '　' + stop.name; ui.detail.replaceChildren();
    if(global.NoribaWorkspace?.ready&&global.NoribaWorkspace.getState().profile==='nakama'){
      const waiting=button('この乗り場の待つ範囲を作る',()=>{closeDialog();global.NoribaWorkspace.openWaitingForStop({mpId:stop.id,municipality:'中間市'}).catch(error=>status(error.message,true));});waiting.setAttribute('data-nf-waiting',stop.id);ui.detail.append(waiting);
    }
    media(stop, ui.detail);
    if (publicElevation(stop) !== null) ui.detail.append(note(elevationNote(stop)));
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
    else if (text(stop.positionNote)) card.append(el('p', { class: 'lg-caution' }, stop.positionNote));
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
    for (const result of planDistances(facility, summary)) { const tr = el('tr'), stop = result.nearest && result.nearest.stop; tr.append(el('th', { scope: 'row' }, result.label), el('td', {}, result.count + '地点'), el('td', {}, stop ? metres(result.nearest.distanceM) + ' ／ ' + (stop.fieldRegistryLink ? '実MP ' + stop.fieldRegistryLink.mpId : '配置点 ' + stop.id) : '比較できる配置点なし')); body.append(tr); }
    table.append(body); const scroll = el('div', { class: 'lg-table-scroll' }); scroll.append(table); ui.plans.append(scroll);
    ui.plans.append(note('上表は現在のA・B・C案の配置点との比較です。初期213地点は計算した仮配置です。「取得済み位置で比較を開始」を選ぶと、実MPを別の候補として計算に使用します。道路距離・人口・標高を用いる既存の施設比較は、施設評価点として追加した後に確認できます。'));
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
    const entranceEvidence=global.FacilityEntranceEvidence&&global.FacilityEntranceEvidence.find(f);
    if(entranceEvidence){ui.facility.append(note(entranceEvidence.summary),note(entranceEvidence.finding),el('a',{href:'./docs/facility-entrance-review.html#'+encodeURIComponent(entranceEvidence.facilityId),target:'_blank',rel:'noopener'},'入口とMPの写真・公式資料の照合結果'));}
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
  function renderChoices(options = {}) {
    if (!data) return;
    const q = ui.search.value.trim().toLocaleLowerCase('ja-JP'), filtered = data.facilities.filter(f => [f.name, f.address, ...f.aliases].join(' ').toLocaleLowerCase('ja-JP').includes(q));
    const previous = selection;
    if (!filtered.some(f => f.id === selection) && !(options.allowEmpty && !selection)) { selection = filtered[0] && filtered[0].id; selectedStop = ''; }
    ui.choices.replaceChildren();
    for (const f of filtered) { const b = button((f.priority ? '先行5施設　' : '') + f.name, () => { if (selection !== f.id) selectedStop = ''; selection = f.id; renderChoices(); renderFacility(); }, { 'aria-pressed': String(f.id === selection), class: 'lg-facility-button' }); ui.choices.append(b); }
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
    if ((lastDraw.search ? lastDraw.search.stops : enabled) && region.key === 'nakama') for (const stop of data.stops) {
      if (!point(stop) || stop.excludeFromNearby) continue;
      const pos = xy(stop); if (!Array.isArray(pos) || !pos.every(Number.isFinite) || pos[0] < 0 || pos[1] < 0 || pos[0] > map.width || pos[1] > map.height) continue;
      let marker = markers.get(stop.id);
      if (!marker) { marker = button('', () => showStop(stop.id, marker), { class: 'lg-marker', 'aria-label': '実MP ' + stop.id + ' ' + stop.name + 'の現地資料' }); markers.set(stop.id, marker); overlay.append(marker); }
      const selected = selectedStop === stop.id, highlighted = chosen.has(stop.id) || selected;
      marker.classList.toggle('lg-marker-selected', highlighted);
      marker.classList.toggle('lg-marker-active', selected);
      const label=lastDraw.search?.labels&&!highlighted;
      marker.classList.toggle('search-number',!!label);
      marker.textContent = selected ? '選択中 MP ' + stop.id : highlighted ? '実MP ' + stop.id : label ? stop.id : '';
      marker.setAttribute('aria-pressed', String(selected));
      marker.setAttribute('aria-label', (selected ? '選択中 MP ' : '実MP ') + stop.id + ' ' + stop.name + 'の現地資料');
      marker.title = '実MP ' + stop.id + ' ' + stop.name; marker.hidden = false;
      marker.style.left = pos[0] * box.width / map.width + 'px'; marker.style.top = pos[1] * box.height / map.height + 'px'; visible.add(stop.id);
    }
    for (const [id, marker] of markers) if (!visible.has(id)) {marker.hidden = true;marker.classList.toggle('lg-marker-active',false);marker.setAttribute('aria-pressed','false');}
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
  function loadComparisonData(options = {}) {
    // Share in-flight validation with the guide and new-workspace initialization.
    if (comparisonDataRequest) return comparisonDataRequest;
    if (!options.refresh && comparisonData) return Promise.resolve(comparisonData);
    if (options.refresh) comparisonData = null;
    comparisonDataRequest = fetchData().then(bundle => {
      comparisonData = bundle;
      return bundle;
    }).finally(() => { comparisonDataRequest = null; });
    return comparisonDataRequest;
  }
  function mount() {
    const host = global.document.getElementById('landmark-guide'); if (!host) return false;
    host.replaceChildren();
    const heading = el('h2', { id: 'lg-heading', tabindex: '-1' }, '施設から実際の乗り場を確認する');
    const intro = el('p', { class: 'lg-intro' }, '現地情報と地域データを結び、利用者の乗り場探しと、担当者の乗り場配置・案内業務を支援します。');
    const statusNode = el('p', { class: 'lg-note', role: 'status', 'aria-live': 'polite' }, '公開データを読み込んでいます…');
    const summary = el('p', { class: 'lg-summary' });
    const source = note(''), refreshButton = button('公開収録データを更新', () => refresh());
    const comparisonControls = el('section', { class: 'lg-comparison-controls' }), comparisonNote = note('');
    const startComparisonButton = button('実位置で比較を開始', startComparison), saveComparisonButton = button('開始前の作業JSONを保存', saveComparisonWork), restoreComparisonButton = button('開始前の作業へ戻す', restoreComparison);
    comparisonControls.append(el('h3', {}, '担当者向け：取得済みの位置を配置計算に反映'), comparisonNote, note('開始すると現在の中間市の3案を置き換えます。現在の作業はJSONで保存でき、開始後はページを閉じるまで復元できます。元の学習・判断・件数調整記録は退避し、新しい比較の実績には引き継ぎません。'), saveComparisonButton, startComparisonButton, restoreComparisonButton);
    const searchLabel = el('label', { class: 'lg-search-label' }, '施設名・住所・旧名から選ぶ'), search = el('input', { type: 'search', id: 'lg-search', placeholder: '例：イオン、なかま病院、中間南小学校' }); searchLabel.append(search);
    const searchCount = el('p', { class: 'lg-note', role: 'status' }), choices = el('div', { class: 'lg-choices' }), facility = el('section', { class: 'lg-facility' });
    const candidatesHost = el('div', { class: 'lg-cards' }), nearbyHost = el('div', { class: 'lg-cards' }), plans = el('div', { class: 'lg-plans' });
    const nearDetails = el('details', { class: 'lg-details' }); nearDetails.append(el('summary', {}, '登録済み地点の中で、直線距離が近い候補を確認'), note('施設代表点からの直線距離です。全市の最寄り、徒歩経路、歩行時間、安全性や利用可能性を示しません。線路・横断箇所・入口の違いを確認してください。'), nearbyHost);
    const staff = el('details', { class: 'lg-details' }); staff.append(el('summary', {}, '担当者向け：施設アクセスと配置案を比較'), note('同じ施設を起点に現地資料と配置案を確認します。担当者による導入・評価実績は未確認です。'), plans);
    staff.addEventListener('toggle', () => { if (staff.open && data) renderPlans(); });
    const mapLabel = el('label', { class: 'lg-map-toggle' }), mapCheck = el('input', { type: 'checkbox' }); mapCheck.checked = true;
    mapLabel.append(mapCheck, global.document.createTextNode('配置検討の地図に実MPの参考位置を表示（青緑の丸）'));
    host.append(el('p', { class: 'lg-eyebrow' }, 'のるーとなかま / 現地資料と施設'), heading, intro, summary, source, statusNode, refreshButton, comparisonControls, searchLabel, searchCount, choices, facility, el('h3', {}, '周辺MPの確認候補'), note('事前調査で挙がった候補です。施設入口からの最寄り・徒歩経路として確定した一覧ではありません。'), candidatesHost, nearDetails, staff, mapLabel);
    const dialog = el('dialog', { class: 'lg-dialog', 'aria-labelledby': 'lg-detail-title' }), detailTitle = el('h2', { id: 'lg-detail-title' }), detail = el('div');
    const dialogHead = el('div', { class: 'lg-dialog-heading' }); dialogHead.append(detailTitle, button('閉じる', closeDialog)); dialog.append(dialogHead, detail); dialog.hidden = true; global.document.body.append(dialog);
    const canvas = global.document.getElementById('planner-map');
    let mapCaption = global.document.getElementById('lg-map-caption');
    if (!mapCaption && canvas) { mapCaption = el('div', { id: 'lg-map-caption', class: 'lg-map-caption' }); canvas.parentElement.insertAdjacentElement('beforebegin', mapCaption); }
    let mapCaptionCheck;
    if (mapCaption) {
      mapCaption.replaceChildren(); const label = el('label'); mapCaptionCheck = el('input', { type: 'checkbox' }); mapCaptionCheck.checked = enabled;
      label.append(mapCaptionCheck, global.document.createTextNode('実MPの参考位置を表示（青緑の丸）'));
      mapCaption.append(label, button('施設・実MP・写真を見る', openHome), note('中間市の初期213地点は計算した仮配置です。実MPの案内レイヤーは独立しています。「取得済み位置で比較を開始」を選ぶと計算にも使用します。'));
      mapCaptionCheck.addEventListener('change', () => { enabled = mapCaptionCheck.checked; mapCheck.checked = enabled; draw(); });
    }
    const comparisonCards = global.document.getElementById('scenario-cards'), comparisonBanner = el('div', { class: 'lg-comparison-banner' }), comparisonBannerText = note('');
    comparisonBanner.append(comparisonBannerText, button('開始前の保存・復元と実MPの出典を見る', openHome)); comparisonBanner.hidden = true;
    if (comparisonCards) comparisonCards.insertAdjacentElement('beforebegin', comparisonBanner);
    ui = { host, heading, status: statusNode, summary, source, refresh: refreshButton, search, searchCount, choices, facility, candidates: candidatesHost, nearby: nearbyHost, plans, mapCheck, mapCaption, dialog, detailTitle, detail, startComparison: startComparisonButton, saveComparison: saveComparisonButton, restoreComparison: restoreComparisonButton, comparisonNote, comparisonBanner, comparisonBannerText };
    renderComparison();
    search.addEventListener('input', renderChoices); mapCheck.addEventListener('change', () => { enabled = mapCheck.checked; if (mapCaptionCheck) mapCaptionCheck.checked = enabled; draw(); });
    dialog.addEventListener('cancel', e => { e.preventDefault(); closeDialog(); });
    global.document.querySelectorAll('[data-landmark-open]').forEach(b => b.addEventListener('click', openHome));
    global.addEventListener('resize', () => draw());
    global.document.addEventListener('noriba-pilot-region-changed', () => { lastDraw = null; for (const marker of markers.values()) marker.hidden = true; if (data) renderPlans(); });
    global.document.addEventListener('noriba-pilot-work-changed', () => { if (data) renderPlans(); });
    global.document.addEventListener('noriba-expansion-changed', renderComparison);
    return true;
  }
  function refresh() {
    if (!ui) return Promise.resolve(false);
    if (refreshing) return refreshing;
    closeDialog(); data = null; selectedStop = ''; renderComparison();
    for (const marker of markers.values()) marker.remove(); markers.clear();
    for (const node of [ui.facility, ui.candidates, ui.nearby, ui.plans, ui.choices]) node.replaceChildren();
    ui.summary.textContent = '公開収録データを確認中'; ui.source.textContent = ''; ui.searchCount.textContent = '';
    ui.refresh.disabled = true; ui.search.disabled = true; status('最新の公開収録データを読み込んでいます…');
    global.NoribaStartup?.showBus?.(ui.status);
    refreshing = (async () => {
      try {
        data = await loadComparisonData({ refresh: true }); if (!data.facilities.some(f => f.id === selection)) selection = data.facilities[0] && data.facilities[0].id;
        const withPhoto = data.stops.filter(s => s.photos.length).length, withVideo = data.stops.filter(s => s.videos.length).length, located = data.stops.filter(point).length;
        ui.summary.textContent = '応募版の実MP ' + data.stops.length + '地点 ／ 座標 ' + located + '地点 ／ 写真 ' + withPhoto + '地点 ／ 公開動画リンク ' + withVideo + '地点 ／ 施設 ' + data.facilities.length + '件';
        status('台帳更新：' + (text(data.updatedAt) || '未記録') + '。実MPの資料と、配置検討の初期213仮配置は別のデータです。');
        ui.source.textContent = text(data.sourceNote);
        renderChoices(); renderFacility(); renderComparison(); if (api.publicWaitingMap) api.publicWaitingMap.refresh(); return true;
      } catch (error) { ui.summary.textContent = '公開収録データは未読込です'; status((error.name === 'AbortError' ? '公開データの読込が時間内に完了しませんでした。' : error.message) + '「公開収録データを更新」で再試行してください。', true); return false; }
      finally { ui.refresh.disabled = false; ui.search.disabled = !data; refreshing = null; }
    })(); return refreshing;
  }
  function init(planner) {
    if (loading) return loading; api = planner; if (!mount()) return Promise.resolve(false);
    loading = refresh(); return loading;
  }
  function setMapSelection(value = {}) {
    if (!ui || !data) return false;
    selection = data.facilities.some(f => f.id === value.facilityId) ? value.facilityId : '';
    selectedStop = data.stops.some(s => s.id === value.stopId) ? value.stopId : '';
    ui.search.value = '';
    renderChoices({ allowEmpty: true }); renderFacility(); draw();
    return true;
  }
  function getSessionState() {
    if (comparisonBusy) throw Error('実MP比較の切替処理が完了してから入口を切り替えてください。');
    return { comparisonBackup: comparisonBackup ? JSON.parse(JSON.stringify(comparisonBackup)) : null, savedWorkSignature };
  }
  function restoreSessionState(value) {
    if (comparisonBusy) throw Error('実MP比較の切替処理が完了してから入口を切り替えてください。');
    comparisonBackup = value && value.comparisonBackup ? JSON.parse(JSON.stringify(value.comparisonBackup)) : null;
    savedWorkSignature = value && typeof value.savedWorkSignature === 'string' ? value.savedWorkSignature : '';
    if (ui) { renderComparison(); renderPlans(); }
    return true;
  }
  const exported = Object.freeze({ init, refresh, draw, showStop, setMapSelection, getSessionState, restoreSessionState, validate, publicElevation, elevationNote, supplementCandidateElevation, supplementScenarioElevations, distance, nearby, candidates, safeURL, planDistances, point, comparisonWork, initialComparisonScenarios, createInitialComparisonWork, loadComparisonData, workSignature });
  global.LandmarkGuide = exported; if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);

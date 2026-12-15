(function (global) {
  'use strict';
  const STORAGE_KEY = 'noriba-mobile-entry-dismissed-v1';
  const RETURN_QUERY = 'entry=mobile';
  const CAPTURE_LINKS = Object.freeze({ waiting: 'field/waiting.html?from=mobile-entry', memo: 'field/index.html?from=mobile-entry' });
  let instance = null;

  function workspaceRequested(href) {
    let url;
    try { url = new URL(href); } catch (_) { return false; }
    if (url.hash) return false;
    const entries = Array.from(url.searchParams.entries());
    return entries.length === 0 || entries.length === 1 &&
      (entries[0][0] === 'workspace' || entries[0][0] === 'entry' && entries[0][1] === 'mobile');
  }

  function shouldOpen({ width, href, seen }) {
    if (!Number.isFinite(width) || width > 900 || width <= 0) return false;
    let url;
    try { url = new URL(href); } catch (_) { return false; }
    // Preserve all existing query/hash entry points, including publicStop.
    if (url.hash) return false;
    const entries = Array.from(url.searchParams.entries());
    const explicit = entries.length === 1 && entries[0][0] === 'entry' && entries[0][1] === 'mobile';
    if (entries.length && !explicit) return false;
    return explicit || !seen;
  }

  function mapRequested(href) {
    let url;
    try { url = new URL(href); } catch (_) { return false; }
    const entries = Array.from(url.searchParams.entries());
    return !url.hash && entries.length === 1 && entries[0][0] === 'view' && entries[0][1] === 'map';
  }

  function navigate(planner, action) {
    const targets = { search: ['home', null], planning: ['map', 'municipal'], learning: ['home', 'learn'], map: ['map', null] };
    const target = targets[action];
    if (!target) return { ok: false, reason: '移動先を選んでください。' };
    if (!planner || !planner.workspace || typeof planner.workspace.navigate !== 'function') return { ok: false, reason: '画面の準備中です。少し待ってから選び直してください。' };
    try {
      const result = planner.workspace.navigate(target[0], { focus: false, ...(target[1] ? { audience: target[1] } : {}) });
      return result && result.ok === true ? result : { ok: false, reason: result && result.reason || '入力中の内容を確認してから、もう一度選んでください。' };
    } catch (error) { return { ok: false, reason: error.message || '現在の画面で入力内容を確認してください。' }; }
  }

  function init(planner) {
    if (instance) return instance;
    const document = global.document;
    if (!document || !document.body) return null;
    const host = document.querySelector('.masthead .header-note');
    if (!host) return null;
    const el = (tag, attrs, text) => {
      const node = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
      if (text) node.textContent = text;
      return node;
    };
    const opener = el('button', { id: 'mobile-entry-open', type: 'button', class: 'me-open', 'aria-haspopup': 'dialog', 'aria-controls': 'mobile-entry' }, '使い方を選ぶ');
    const dialog = el('dialog', { id: 'mobile-entry', class: 'me-dialog', 'aria-labelledby': 'me-title', 'aria-describedby': 'me-intro' });
    const title = el('h2', { id: 'me-title', tabindex: '-1' }, '今日は、何をしますか？');
    const intro = el('p', { id: 'me-intro', class: 'me-intro' }, '乗り場を探すときも、現地で記録するときも。');
    const cards = el('div', { class: 'me-cards' });
    const message = el('p', { id: 'me-status', class: 'me-status', role: 'status', 'aria-live': 'polite' });
    const back = el('button', { type: 'button', class: 'me-back' }, '閉じて現在の画面へ');
    let returnFocus = null, seen = false, autoPending = false;
    try { seen = global.sessionStorage.getItem(STORAGE_KEY) === '1'; } catch (_) {}

    function remember() { seen = true; try { global.sessionStorage.setItem(STORAGE_KEY, '1'); } catch (_) {} }
    function close({ rememberChoice = true, restoreFocus = true } = {}) {
      autoPending = false;
      if (rememberChoice) remember();
      if (dialog.open) dialog.close();
      if (restoreFocus) {
        const focus = returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function' ? returnFocus : opener;
        focus.focus({ preventScroll: true });
      }
    }
    function open() {
      autoPending = false;
      if (workspaceRequested(global.location.href) && global.NoribaWorkspace?.ready && typeof global.NoribaWorkspace.showEntrance === 'function') {
        return global.NoribaWorkspace.showEntrance()?.ok === true;
      }
      if (global.innerWidth > 900 || dialog.open || typeof dialog.showModal !== 'function') return false;
      // Do not cover another confirmation or an open photo dialog.
      if (document.querySelector('dialog[open]')) return false;
      returnFocus = document.activeElement;
      message.textContent = '';
      dialog.showModal(); title.focus({ preventScroll: true });
      return true;
    }
    function activate(action) {
      const result = navigate(planner, action);
      if (!result.ok) { message.textContent = result.reason + ' 「閉じて現在の画面へ」から戻れます。'; return false; }
      close({ restoreFocus: false });
      const target = document.getElementById(action === 'search' ? 'lg-heading' : 'workspace-screen-title');
      if (target) {
        target.scrollIntoView({ block: 'start', behavior: 'auto' });
        target.focus({ preventScroll: true });
      }
      return true;
    }
    function card(number, heading, description) {
      const section = el('section', { class: 'me-card', 'aria-labelledby': 'me-card-' + number });
      section.append(el('span', { class: 'me-number', 'aria-hidden': 'true' }, number), el('h3', { id: 'me-card-' + number }, heading), el('p', {}, description));
      const actions = el('div', { class: 'me-actions' }); section.append(actions); cards.append(section);
      return actions;
    }
    function actionButton(parent, action, label) {
      const button = el('button', { type: 'button', class: 'me-action', 'data-mobile-action': action }, label);
      button.addEventListener('click', () => activate(action)); parent.append(button);
    }
    function captureLink(parent, href, label) {
      const link = el('a', { href, target: '_blank', rel: 'noopener', class: 'me-action' });
      link.append(el('span', {}, label), el('small', {}, '別タブで開く'));
      link.addEventListener('click', () => close()); parent.append(link);
    }
    const search = card('01', '乗り場を探す', '施設から実際のMP候補を選び、写真・動画で場所を確認します。');
    actionButton(search, 'search', '施設から乗り場を探す');
    const field = card('02', '現地で登録する', '写真に待つ範囲の候補を描く、または写真と気づきを記録します。');
    captureLink(field, CAPTURE_LINKS.waiting, '待つ範囲を作る');
    captureLink(field, CAPTURE_LINKS.memo, '写真・現地メモを残す');
    const planning = card('03', '配置・学習', '地図で乗り場の置き方を検討し、同じ条件で案を比べます。');
    actionButton(planning, 'planning', '配置を検討する');
    actionButton(planning, 'learning', '学習画面を開く');
    dialog.append(title, intro, cards, message, back);
    host.append(opener); document.body.append(dialog);
    opener.addEventListener('click', open);
    back.addEventListener('click', () => close());
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    global.addEventListener('resize', () => { if (global.innerWidth > 900 && dialog.open) close({ rememberChoice: false, restoreFocus: false }); });
    instance = Object.freeze({ open, close, activate });
    if (mapRequested(global.location.href)) {
      const result = navigate(planner, 'map');
      const target = document.getElementById(result.ok ? 'workspace-screen-title' : 'workspace-navigation-status');
      if (target && result.ok) target.focus({ preventScroll: true });
      else if (target) target.textContent = result.reason;
    }
    const workspaceLink = workspaceRequested(global.location.href);
    const explicitWorkspace = workspaceLink && new URL(global.location.href).searchParams.has('workspace');
    const autoRequested = shouldOpen({ width: global.innerWidth, href: global.location.href, seen }) || explicitWorkspace && global.innerWidth > 0 && global.innerWidth <= 900;
    if (autoRequested && !(workspaceLink && global.NoribaStartup?.active)) {
      if (workspaceLink && typeof global.NoribaWorkspace?.init === 'function' && typeof global.setTimeout === 'function') {
        // The shared workspace owns the normal entrance on every screen size.
        // Keep the legacy page usable if that optional module cannot initialize.
        autoPending = true;
        let attempts = 0;
        const waitForWorkspace = () => {
          if (!autoPending) return;
          if (global.NoribaWorkspace?.ready) { autoPending = false; return; }
          if (++attempts >= 20) { open(); return; }
          global.setTimeout(waitForWorkspace, 250);
        };
        global.setTimeout(waitForWorkspace, 250);
      } else open();
    }
    return instance;
  }
  const api = Object.freeze({ init, shouldOpen, workspaceRequested, mapRequested, navigate, captureLinks: CAPTURE_LINKS, returnQuery: RETURN_QUERY });
  global.MobileEntry = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const css = fs.readFileSync(__dirname + '/../landmark-guide.css', 'utf8');
// Compare the actual inherited button rules with the overlay rules. The page
// inserts the map into .learning-shell on both mobile and desktop.
const head = html.slice(0, html.indexOf('</head>'));
const sources = [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).concat(css);
const rules = sources.flatMap(source => [...source.matchAll(/([^{}]+)\{([^{}]+)\}/g)].flatMap(m => m[1].trim().split(',').map(selector => ({selector: selector.trim(), body: m[2]}))));
function specificity(selector) {
  return [ (selector.match(/#[\w-]+/g) || []).length, (selector.match(/[.:][\w-]+/g) || []).length, (selector.replace(/[.#:][\w-]+/g, '').match(/\b[a-z]+\b/g) || []).length ];
}
function markerStyle(selected = false, focused = false) {
  const applicable = new Set(['button', '.learning-shell button', '.lg-marker', '.lg-map-overlay > button.lg-marker']);
  if (selected) { applicable.add('.lg-marker-selected'); applicable.add('.lg-map-overlay > button.lg-marker-selected'); }
  if (focused) { applicable.add('.lg-marker:focus'); applicable.add('.lg-map-overlay > button.lg-marker:focus'); }
  const winners = {};
  for (const rule of rules) if (applicable.has(rule.selector)) {
    const rank = specificity(rule.selector).reduce((n, x) => n * 100 + x, 0);
    for (const declaration of rule.body.split(';')) {
      const split = declaration.indexOf(':'); if (split < 0) continue;
      const key = declaration.slice(0, split).trim(), value = declaration.slice(split + 1).trim();
      if (!winners[key] || rank >= winners[key].rank) winners[key] = {rank, value};
    }
  }
  return Object.fromEntries(Object.entries(winners).map(([key, x]) => [key, x.value]));
}

test('ordinary map markers stay compact and teal under the actual learning-shell button cascade', () => {
  const style = markerStyle();
  assert.equal(style.width, '17px'); assert.equal(style.height, '17px');
  assert.equal(style['min-width'], '0'); assert.equal(style['min-height'], '0');
  assert.equal(style.padding, '0'); assert.equal(style.margin, '0');
  assert.equal(style.background, '#007f78'); assert.equal(style['border-radius'], '50%');
  assert.equal(style.color, 'white'); assert.equal(style.border, '2px solid white');
  // Other controls retain their existing touch target size and padding.
  assert(rules.some(r => r.selector === '.learning-shell button' && /min-height:48px/.test(r.body)));
  assert(rules.some(r => r.selector === '.learning-shell button' && /padding:10px 16px/.test(r.body)));
});

test('selected and keyboard-focused markers retain their label and focus styles', () => {
  const selected = markerStyle(true);
  assert.equal(selected.width, 'auto'); assert.equal(selected.height, 'auto');
  assert.equal(selected['min-height'], '32px'); assert.equal(selected.padding, '4px 8px');
  assert.equal(selected.background, '#006b61'); assert.equal(selected['border-radius'], '6px');
  const focused = markerStyle(false, true);
  assert.equal(focused['min-width'], '28px'); assert.equal(focused['min-height'], '28px');
  assert.equal(focused.background, '#007f78'); assert.equal(focused.padding, '0');
  assert.equal(markerStyle(true, true).width, 'auto');
});

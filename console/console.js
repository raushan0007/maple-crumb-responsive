/* Screen Console for the Maple & Crumb starter.
   Loads the bakery site in frames of different widths, finds what breaks, checks the site
   against the learner's design (design.json) and saves results to console/state.json.
   Opened through `npm start` it can save; opened anywhere else (for example on Netlify) it is read-only. */
'use strict';

const $ = (s, root) => (root || document).querySelector(s);
const FIELDS = ['Item', 'Description', 'Allergens', 'Size', 'Price', 'Baked on'];
const BASE_LINKS = ['Home', 'Our Menu', 'Our Story', 'Visit Us', 'Order Online'];
const DEFAULT_PAGES = [
  { file: 'index.html', name: 'Home' }, { file: 'menu.html', name: 'Our Menu' }, { file: 'about.html', name: 'Our Story' },
  { file: 'visit.html', name: 'Visit Us' }, { file: 'order.html', name: 'Order Online' }
];
const TOUCH_MAX = 1023;
const PHONE_MAX = 767;
const MIN_W = 320, MAX_W = 1440;
const SWEEP = (() => { const a = []; for (let w = MIN_W; w <= MAX_W; w += 40) a.push(w); a.push(375, 768); return [...new Set(a)].sort((x, y) => x - y); })();
const LINK_OPTS = [['visible', 'Always on screen'], ['menu', 'In the ☰ menu'], ['hidden', 'Not on phones']];
const FIELD_OPTS = [['card', 'On the card'], ['tap', 'Behind a tap'], ['hidden', 'Not on phones']];
// The DevTools exercise always uses the same box on the original site, so it works at any point in the mission.
const DIAG = { page: 'index.html', source: 'original', width: 375, selector: '.hero img', desc: 'the photo of the loaf on the Home page' };

let SERVER = false;
let state = { lastRun: null, history: [], changeRequest: {}, diagnosis: null, introReadAt: null, designSavedAt: null };
let design = {};
let draft = null, dirty = false;
let pages = DEFAULT_PAGES.slice();
let siteLinks = BASE_LINKS.slice();
let rowNeed = null;
let sweeps = { site: {}, original: {} };
let lastVersion = null;
let running = false, rerunQueued = false;
let lastDragMeasure = null;
let diagFeedback = null;
const view = { tab: 'drag', page: 'index.html', source: 'site', width: 375, outlines: true, panel: null };

/* ---------- small helpers ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const low = s => norm(s).toLowerCase();
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const kind = w => (w <= PHONE_MAX ? 'phone' : w <= TOUCH_MAX ? 'tablet' : 'laptop');
const pageName = file => (pages.find(p => p.file === file) || { name: file }).name;
function uniq(a) { return [...new Set(a)]; }

async function fetchJSON(url) {
  try { const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
}
async function fetchText(url) {
  try { const r = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null; return await r.text(); } catch (e) { return null; }
}
async function post(url, body) {
  if (!SERVER) return false;
  try { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok; } catch (e) { return false; }
}
const frameSrc = (source, file) => `../${source}/${file}?v=${Date.now()}`;
let probeQueue = Promise.resolve();
function withProbe(fn) { const p = probeQueue.then(fn, fn); probeQueue = p.catch(() => {}); return p; }

function loadInto(iframe, url) {
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; iframe.removeEventListener('load', finish); resolve(iframe); };
    iframe.addEventListener('load', finish);
    iframe.src = url;
    setTimeout(finish, 8000);
  });
}
async function settle(iframe) {
  const doc = iframe.contentDocument;
  if (!doc) return;
  try { await Promise.race([doc.fonts.ready, sleep(1500)]); } catch (e) {}
  await Promise.all([...doc.images].map(img => img.complete ? 0 : new Promise(r => { img.addEventListener('load', r); img.addEventListener('error', r); setTimeout(r, 2000); })));
}
// Resizing is synchronous on purpose: Chrome pauses animation frames and slows timers in background
// tabs, and the console usually sits behind the learner's coding agent while it runs.
async function sizeFrame(iframe, w, h) {
  iframe.style.width = w + 'px';
  if (h) iframe.style.height = h + 'px';
  void iframe.offsetWidth;
  const doc = iframe.contentDocument;
  if (doc && doc.documentElement) void doc.documentElement.offsetWidth;
}
// Jump any CSS transition (a sliding menu, say) to its end state, so it can be measured straight away.
async function finishMotion(doc) {
  await Promise.resolve();
  void doc.documentElement.offsetWidth;
  try { doc.getAnimations().forEach(a => { try { a.finish(); } catch (e) { a.cancel(); } }); } catch (e) {}
  void doc.documentElement.offsetWidth;
}

/* ---------- reading the page ---------- */
function vis(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const cs = el.ownerDocument.defaultView.getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
}
function clipperOf(el) {
  const doc = el.ownerDocument, win = doc.defaultView, vw = doc.documentElement.clientWidth;
  for (let p = el.parentElement; p && p !== doc.body && p !== doc.documentElement; p = p.parentElement) {
    const ox = win.getComputedStyle(p).overflowX;
    if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
      const r = p.getBoundingClientRect();
      if (r.right <= vw + 1) return { kind: ox === 'auto' || ox === 'scroll' ? 'scroll' : 'clip', rect: r };
    }
  }
  return null;
}
function parked(el) {
  const doc = el.ownerDocument, win = doc.defaultView;
  for (let p = el; p && p !== doc.body; p = p.parentElement) {
    const cs = win.getComputedStyle(p);
    if (cs.position === 'fixed' || cs.position === 'absolute' || (cs.transform && cs.transform !== 'none')) return true;
  }
  return false;
}
function describe(el) {
  const t = el.tagName.toLowerCase();
  const txt = norm(el.innerText || el.textContent);
  const short = txt.length > 36 ? txt.slice(0, 34) + '…' : txt;
  if (t === 'a') return short ? `the “${short}” link` : (el.querySelector('img') ? `the “${el.querySelector('img').alt || 'image'}” link` : 'a link');
  if (t === 'button' || el.getAttribute('role') === 'button' || t === 'summary') return `the “${short || el.getAttribute('aria-label') || 'menu'}” button`;
  if (t === 'img') return `the image “${el.alt || 'no description'}”`;
  if (t === 'svg') return 'an icon';
  if (t === 'input' || t === 'select' || t === 'textarea') {
    const lab = el.id && el.ownerDocument.querySelector(`label[for="${el.id}"]`);
    return `the “${lab ? norm(lab.textContent) : (el.name || t)}” field`;
  }
  if (/^h[1-6]$/.test(t)) return `the heading “${short}”`;
  if ((t === 'td' || t === 'th') && el.dataset.field) return `the ${el.dataset.field} column`;
  if (t === 'td' || t === 'th') return `a table cell “${short}”`;
  if (t === 'p') return `the text “${short}”`;
  if (t === 'label') return `the label “${short}”`;
  if (t === 'li') return `the list item “${short}”`;
  if (t === 'table') return 'a table';
  const cls = el.classList.length ? '.' + [...el.classList].join('.') : '';
  const host = el.parentElement && el.parentElement.closest('header, footer, nav, form, main');
  const where = host ? ` in the ${host.tagName === 'MAIN' ? 'main content' : host.tagName.toLowerCase()}` : '';
  return `the box <${t}${cls}>${where}`;
}
function cssPath(el) {
  const parts = [];
  for (let n = el; n && n.nodeType === 1 && n.tagName !== 'HTML'; n = n.parentElement) {
    if (n.tagName === 'BODY') { parts.unshift('body'); break; }
    const i = [...n.parentElement.children].indexOf(n) + 1;
    parts.unshift(`${n.tagName.toLowerCase()}:nth-child(${i})`);
  }
  return parts.join(' > ');
}
const LEAF = 'a,button,img,svg,input,select,textarea,h1,h2,h3,h4,p,label,td,th,li,summary,[role=button]';

function measure(doc) {
  const win = doc.defaultView, root = doc.documentElement;
  const vw = root.clientWidth;
  const scrolls = root.scrollWidth > vw + 1;
  const res = { vw, scrolls, cutoff: [], causes: [], small: [], smallText: [] };
  const off = new Set();
  for (const el of doc.body.querySelectorAll('*')) {
    if (el.closest('#__mcOverlay') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right <= vw + 1) continue;
    const clip = clipperOf(el);
    if (clip && clip.kind === 'scroll') continue;
    if (clip && clip.kind === 'clip' && r.left >= clip.rect.right - 1) continue;
    if (r.left >= vw - 1 && !scrolls && parked(el)) continue;
    off.add(el);
  }
  for (const el of off) {
    const p = el.parentElement;
    if (!p || !off.has(p)) res.causes.push({ el, desc: describe(el), path: cssPath(el) });
  }
  const leaves = new Set(), seenDesc = new Set();
  for (const el of off) {
    if (!el.matches(LEAF)) continue;
    let inside = false;
    for (let a = el.parentElement; a; a = a.parentElement) if (leaves.has(a)) { inside = true; break; }
    if (inside) continue;
    leaves.add(el);
    const r = el.getBoundingClientRect();
    const desc = describe(el);
    res.cutoff.push({ el, desc, full: r.left >= vw - 1, dup: seenDesc.has(desc) });
    seenDesc.add(desc);
  }
  if (vw <= TOUCH_MAX) {
    for (const el of doc.body.querySelectorAll('a[href],button,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea,summary,[role=button]')) {
      if (el.closest('#__mcOverlay')) continue;
      if (el.tagName === 'A' && el.closest('p, td, th')) continue;
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= 0 || r.left >= vw || r.bottom <= 0) continue;
      if (r.width < 43.5 || r.height < 43.5) res.small.push({ el, desc: describe(el), w: Math.round(r.width), h: Math.round(r.height) });
    }
  }
  if (vw <= PHONE_MAX) {
    for (const el of doc.body.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),select,textarea')) {
      if (!vis(el)) continue;
      const size = parseFloat(win.getComputedStyle(el).fontSize);
      if (size < 16) res.smallText.push({ el, desc: describe(el), size: Math.round(size * 10) / 10 });
    }
  }
  return res;
}

function splitSelectors(text) {
  const out = []; let depth = 0, cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function eachRule(doc, fn) {
  const win = doc.defaultView;
  const walk = (rules, media) => {
    for (const r of rules) {
      if (r.media && r.cssRules) { walk(r.cssRules, media.concat(r.media.mediaText)); continue; }
      if (!r.selectorText) { if (r.cssRules) walk(r.cssRules, media); continue; }
      fn(r, media, win);
      if (r.cssRules && r.cssRules.length) walk(r.cssRules, media);
    }
  };
  for (const s of doc.styleSheets) { let rules; try { rules = s.cssRules; } catch (e) { continue; } walk(rules, []); }
}
function hoverOnlyRules(doc) {
  const all = new Set(), found = [];
  eachRule(doc, r => splitSelectors(r.selectorText).forEach(p => all.add(norm(p))));
  const reveal = ['display', 'visibility', 'opacity', 'max-height', 'height', 'transform', 'clip-path', 'left', 'right', 'top', 'pointer-events'];
  eachRule(doc, (r, media) => {
    if (media.some(m => /(any-)?hover\s*:\s*hover|pointer\s*:\s*fine/i.test(m))) return;
    if (!reveal.some(p => r.style.getPropertyValue(p))) return;
    for (const part of splitSelectors(r.selectorText)) {
      if (!/:hover(?![\w-])\s*(?:[>+~]\s*|\s+)[^\s]/.test(part)) continue;
      const alt = norm(part.replace(/:hover(?![\w-])/, ':focus-within'));
      if (all.has(alt)) continue;
      found.push(norm(part));
    }
  });
  return uniq(found);
}
function viewportProblem(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  const m = d.querySelector('meta[name="viewport" i]');
  if (!m) return 'has no viewport tag';
  const c = (m.getAttribute('content') || '').toLowerCase().replace(/\s/g, '');
  if (!c.includes('width=device-width')) return 'has a viewport tag without width=device-width';
  if (/user-scalable=(no|0)/.test(c) || /maximum-scale=(1(\.0+)?|0?\.\d+)(,|$)/.test(c)) return 'has a viewport tag that stops people zooming in';
  return null;
}

/* ---------- navigation helpers for the design check ---------- */
function linkSet(doc, labels) {
  const vw = doc.documentElement.clientWidth;
  const want = new Map(labels.map(l => [low(l), l]));
  const seen = new Set();
  for (const a of doc.querySelectorAll('header a[href], nav a[href]')) {
    if (a.closest('footer') || a.closest('#__mcOverlay')) continue;
    const lab = want.get(low(a.textContent));
    if (!lab || !vis(a)) continue;
    const r = a.getBoundingClientRect();
    if (r.right <= 1 || r.left >= vw - 1 || r.bottom <= 0) continue;
    seen.add(lab);
  }
  return seen;
}
function linkEls(doc, label) {
  return [...doc.querySelectorAll('header a[href], nav a[href]')].filter(a => !a.closest('footer') && low(a.textContent) === low(label) && vis(a));
}
function findToggle(doc) {
  const vw = doc.documentElement.clientWidth;
  return [...doc.querySelectorAll('header button, nav button, header [aria-expanded], nav [aria-expanded], header summary, nav summary')]
    .find(el => { if (!vis(el)) return false; const r = el.getBoundingClientRect(); return r.right > 0 && r.left < vw; });
}
function topLinks(doc) {
  const vw = doc.documentElement.clientWidth, out = [];
  for (const a of doc.querySelectorAll('header a[href], nav a[href]')) {
    if (a.closest('footer') || !vis(a)) continue;
    const t = norm(a.textContent);
    const r = a.getBoundingClientRect();
    if (!t || r.left >= vw) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}
function measureRow(doc, labels) {
  const rects = labels.flatMap(l => linkEls(doc, l)).map(a => a.getBoundingClientRect());
  if (!rects.length) return null;
  const span = Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left));
  const logo = doc.querySelector('header img');
  const logoW = logo && vis(logo) ? logo.getBoundingClientRect().width : 0;
  return Math.round(span + logoW + 80);
}
function sameRow(doc, labels) {
  const centers = labels.map(l => linkEls(doc, l)[0]).filter(Boolean).map(a => { const r = a.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
  if (centers.length < 2) return true;
  return Math.max(...centers) - Math.min(...centers) < 16;
}
function wrappedLinks(doc, labels) {
  return labels.filter(l => linkEls(doc, l).some(a => {
    const range = doc.createRange();
    range.selectNodeContents(a);
    const tops = new Set([...range.getClientRects()].filter(r => r.width > 0.5).map(r => Math.round(r.top / 4)));
    return tops.size > 1;
  }));
}
const listText = set => {
  const order = designLabels();
  const arr = [...set].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  return arr.length ? arr.join(', ') : 'nothing';
};
const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

/* ---------- design ---------- */
function designLabels() {
  const labels = uniq(siteLinks.concat(Object.keys((design && design.phoneLinks) || {})));
  if (state.changeRequest && state.changeRequest.openedAt && !labels.includes('Gift Cards')) labels.push('Gift Cards');
  return labels;
}
function designMissing(d) {
  const miss = [];
  const pl = d.phoneLinks || {};
  const labels = designLabels();
  const undecided = labels.filter(l => !pl[l]);
  if (undecided.length) miss.push('where these links go on phones: ' + undecided.join(', '));
  if (Object.values(pl).includes('visible') && !d.visibleLinksPosition) miss.push('where the always-visible links sit on phones (top or bottom)');
  if (!Number.isFinite(d.breakpoint)) miss.push('your breakpoint');
  const mc = d.menuCard || {};
  const fieldsLeft = FIELDS.filter(f => f !== 'Item' && !mc[f]);
  if (fieldsLeft.length) miss.push('what the menu cards show on phones: ' + fieldsLeft.join(', '));
  return miss;
}

async function checkDesign(probe) {
  const missing = designMissing(design);
  if (missing.length) return { status: 'unset', items: [], missing };
  const items = [];
  const add = (pass, text, page, width) => items.push({ pass, text, page, width });
  const pl = design.phoneLinks;
  const labels = Object.keys(pl).filter(l => designLabels().includes(l));
  const B = Math.round(design.breakpoint);
  const visible = new Set(labels.filter(l => pl[l] === 'visible'));
  const inMenu = new Set(labels.filter(l => pl[l] === 'menu'));
  const opened = new Set([...visible, ...inMenu]);

  if (B < 400 || B > 1280) add(false, `Your breakpoint is ${B}px. Pick a width between 400 and 1280 pixels.`, 'index.html', 375);
  const narrow = uniq([375, 768 < B ? 768 : null, B - 1].filter(w => w && w >= MIN_W && w < B));
  const wide = uniq([B, 768 >= B ? 768 : null, 1280].filter(w => w && w >= B && w <= MAX_W));

  for (const w of narrow) {
    await loadInto(probe, frameSrc('site', 'index.html')); await settle(probe); await sizeFrame(probe, w, 760);
    const doc = probe.contentDocument;
    const now = linkSet(doc, labels);
    add(sameSet(now, visible), `At ${w}px, the links you see without opening anything: ${listText(now)}. Your design: ${listText(visible)}.`, 'index.html', w);
    if (design.visibleLinksPosition === 'bottom' && visible.size) {
      const vh = doc.documentElement.clientHeight;
      const low_ = [...visible].every(l => linkEls(doc, l).some(a => a.getBoundingClientRect().top > vh * 0.6));
      add(low_, `At ${w}px, your always-visible links sit in a bar at the bottom of the screen.`, 'index.html', w);
    }
    if (inMenu.size) {
      const toggle = findToggle(doc);
      if (!toggle) { add(false, `At ${w}px, there is a menu button that opens the rest of your links.`, 'index.html', w); continue; }
      toggle.click(); await finishMotion(doc);
      const afterOpen = linkSet(doc, labels);
      add(sameSet(afterOpen, opened), `At ${w}px, opening the menu shows: ${listText(afterOpen)}. Your design: ${listText(opened)}.`, 'index.html', w);
      toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      await finishMotion(doc);
      const afterEsc = linkSet(doc, labels);
      add(sameSet(afterEsc, visible), `At ${w}px, pressing Escape closes the menu again.`, 'index.html', w);
    }
  }
  for (const w of wide) {
    await loadInto(probe, frameSrc('site', 'index.html')); await settle(probe); await sizeFrame(probe, w, 800);
    const doc = probe.contentDocument;
    const now = linkSet(doc, labels);
    const all = labels.every(l => now.has(l));
    const row = all && sameRow(doc, labels);
    const squeezed = all && row ? wrappedLinks(doc, labels) : [];
    const missingL = labels.filter(l => !now.has(l));
    add(all && row && !squeezed.length, !all
      ? `At ${w}px, every link is in the top row. Missing or cut off: ${missingL.join(', ')}.`
      : !row ? `At ${w}px, the links don’t fit in one row any more, so some drop onto a second line.`
      : squeezed.length ? `At ${w}px, the row is too tight, so these links squeeze their text onto two lines: ${squeezed.join(', ')}.`
      : `At ${w}px, all ${labels.length} links sit in one row.`, 'index.html', w);
  }

  // Menu page: cards on a phone, every detail on a laptop
  const mc = design.menuCard;
  const onCard = FIELDS.filter(f => f === 'Item' || mc[f] === 'card');
  const tap = FIELDS.filter(f => mc[f] === 'tap');
  const hidden = FIELDS.filter(f => mc[f] === 'hidden');
  await loadInto(probe, frameSrc('site', 'menu.html')); await settle(probe); await sizeFrame(probe, 375, 760);
  let doc = probe.contentDocument;
  const fieldShown = (item, f) => [...item.querySelectorAll(`[data-field="${f}"]`)].some(el => {
    if (!vis(el)) return false; const r = el.getBoundingClientRect(); return r.left < 375 && r.right > 0;
  });
  const cards = [...doc.querySelectorAll('[data-item]')].filter(vis);
  if (!cards.length) add(false, 'At 375px, the menu shows its items. The console finds each item by its data-item attribute, so keep it on every item.', 'menu.html', 375);
  else {
    let wrong = null;
    for (const it of cards) {
      const shown = FIELDS.filter(f => fieldShown(it, f));
      if (onCard.some(f => !shown.includes(f)) || tap.concat(hidden).some(f => shown.includes(f))) { wrong = { it, shown }; break; }
    }
    const nm = it => norm((it.querySelector('[data-field="Item"]') || it).textContent).slice(0, 40);
    add(!wrong, wrong
      ? `At 375px, a menu card shows ${wrong.shown.join(', ') || 'no fields'} for “${nm(wrong.it)}”. Your design: ${onCard.join(', ')}.`
      : `At 375px, each of the ${cards.length} menu cards shows ${onCard.join(', ')}.`, 'menu.html', 375);
    if (tap.length) {
      const it = cards[0];
      const ctl = [...it.querySelectorAll('button, summary, [aria-expanded]')].find(vis);
      if (!ctl) add(false, `At 375px, each menu card has a button that shows ${tap.join(', ')}.`, 'menu.html', 375);
      else {
        ctl.click(); await finishMotion(doc);
        const shown = FIELDS.filter(f => fieldShown(it, f));
        const ok = tap.every(f => shown.includes(f)) && !hidden.some(f => shown.includes(f));
        add(ok, ok ? `At 375px, tapping a card’s button shows ${tap.join(', ')}.` : `At 375px, tapping a card’s button shows ${shown.join(', ')}. Your design adds ${tap.join(', ')}${hidden.length ? ` and never shows ${hidden.join(', ')}` : ''}.`, 'menu.html', 375);
        if (shown.length) ctl.click();
      }
    }
  }
  await loadInto(probe, frameSrc('site', 'menu.html')); await settle(probe); await sizeFrame(probe, 1280, 800);
  doc = probe.contentDocument;
  const wideItems = [...doc.querySelectorAll('[data-item]')].filter(vis);
  const complete = wideItems.length > 0 && wideItems.every(it => FIELDS.every(f => [...it.querySelectorAll(`[data-field="${f}"]`)].some(vis)));
  add(complete, complete ? `At 1280px, the menu still shows every detail for all ${wideItems.length} items.` : 'At 1280px, the menu shows every detail (all six columns) for every item.', 'menu.html', 1280);

  // The owner's change request
  if (state.changeRequest && state.changeRequest.openedAt) {
    const g = pl['Gift Cards'];
    if (g === 'hidden') add(false, 'The owner asked for Gift Cards to be easy to find on phones, so it can’t be left off the phone navigation.', 'index.html', 375);
    await loadInto(probe, frameSrc('site', 'index.html')); await settle(probe); await sizeFrame(probe, 1280, 800);
    const a = linkEls(probe.contentDocument, 'Gift Cards')[0];
    const href = a && a.getAttribute('href');
    const target = href && !/^https?:/.test(href) ? href.split('#')[0] : null;
    const exists = target ? (await fetchText('../site/' + target)) !== null : false;
    add(!!exists, exists ? `The Gift Cards link opens ${target}.` : 'The Gift Cards link opens a Gift Cards page that exists in site/.', 'index.html', 1280);
  }
  return { status: items.every(i => i.pass) ? 'match' : 'mismatch', items, missing: [] };
}

/* ---------- the full run ---------- */
function ranges(ws) {
  const out = []; let start = null, prev = null;
  for (const w of ws) {
    if (start === null) { start = prev = w; continue; }
    if (w - prev <= 57) { prev = w; continue; }
    out.push([start, prev]); start = prev = w;
  }
  if (start !== null) out.push([start, prev]);
  return out.map(([a, b]) => a === b ? `${a}px` : `${a}–${b}px`).join(', ');
}

async function sweepSource(source, probe, pageList) {
  const result = {};
  for (const p of pageList) {
    await loadInto(probe, frameSrc(source, p.file)); await settle(probe);
    result[p.file] = [];
    for (const w of SWEEP) {
      await sizeFrame(probe, w, 800);
      const m = measure(probe.contentDocument);
      result[p.file].push([w, m.scrolls || m.cutoff.length ? 1 : 0]);
    }
  }
  return result;
}

async function runAll() {
  if (running) { rerunQueued = true; return; }
  running = true;
  setRunning(true);
  const probe = $('#probe');
  try {
    await withProbe(() => runChecks(probe));
  } catch (e) {
    console.error(e);
    showBanner('The checks stopped with an error: ' + e.message + '. Press Run the checks again.');
  } finally {
    running = false;
    setRunning(false);
    renderAll();
    refreshDisplay(false);
    if (rerunQueued) { rerunQueued = false; runAll(); }
  }
}

async function runChecks(probe) {
  const startedAt = Date.now();
  {
    design = (await fetchJSON('../design.json')) || {};
    if (!dirty) draft = JSON.parse(JSON.stringify(design));
    await loadInto(probe, frameSrc('site', 'index.html')); await settle(probe); await sizeFrame(probe, 1440, 800);
    let doc = probe.contentDocument;
    // pages from the site's own links
    const found = DEFAULT_PAGES.slice();
    for (const a of doc.querySelectorAll('header a[href], nav a[href], footer a[href]')) {
      const href = a.getAttribute('href') || '';
      if (/^(https?:|mailto:|tel:|#|\/\/)/i.test(href)) continue;
      const file = href.split('#')[0].split('?')[0].replace(/^\.\//, '');
      if (!/\.html?$/i.test(file) || file.includes('/') || found.some(p => p.file === file)) continue;
      found.push({ file, name: norm(a.textContent) || file });
    }
    pages = found;
    siteLinks = uniq(BASE_LINKS.concat(topLinks(doc).filter(t => !['Breads', 'Pastries', 'Cakes'].includes(t))));
    rowNeed = measureRow(doc, siteLinks);
    renderPageSelect();

    const fails = { viewport: [], overflow: [], tap: [], text: [], hover: [] };
    const sweep = {};
    for (const p of pages) {
      const html = await fetchText('../site/' + p.file);
      if (html === null) { fails.viewport.push({ text: `${p.name} (${p.file}) is linked from the site but doesn’t exist yet`, page: p.file, width: 375 }); continue; }
      const vp = viewportProblem(html);
      if (vp) fails.viewport.push({ text: `${p.name} ${vp}`, page: p.file, width: 375 });
      await loadInto(probe, frameSrc('site', p.file)); await settle(probe);
      doc = probe.contentDocument;
      for (const sel of hoverOnlyRules(doc)) fails.hover.push({ text: `${p.name}: the CSS rule ${sel} only opens it when a mouse hovers`, html: `${esc(p.name)}: the CSS rule <code>${esc(sel)}</code> only opens it when a mouse hovers`, page: p.file, width: 1280, key: sel, pageName: p.name });
      sweep[p.file] = [];
      const bad = [];
      let narrowest = null;
      for (const w of SWEEP) {
        await sizeFrame(probe, w, 800);
        const m = measure(probe.contentDocument);
        const broken = m.scrolls || m.cutoff.length > 0;
        sweep[p.file].push([w, broken ? 1 : 0]);
        if (broken) { bad.push(w); if (!narrowest) narrowest = m; }
        if (w === 375 || w === 768) {
          if (m.small.length) fails.tap.push({ text: `${p.name} at ${w}px: ${m.small.length} too small to tap, like ${uniq(m.small.map(s => `${s.desc} (${s.w}×${s.h})`)).slice(0, 3).join(', ')}`, page: p.file, width: w });
        }
        if (w === 375 && m.smallText.length) fails.text.push({ text: `${p.name}: ${m.smallText.map(s => `${s.desc} uses ${s.size}px text`).join(', ')}`, page: p.file, width: 375 });
      }
      if (bad.length) {
        const causes = uniq(narrowest.causes.map(c => c.desc)).slice(0, 3).join(', ');
        const cut = uniq(narrowest.cutoff.map(c => c.desc));
        fails.overflow.push({ text: `${p.name} at ${ranges(bad)}: ${cut.length ? `${cut.length} things cut off, like ${cut.slice(0, 3).join(', ')}` : 'scrolls sideways'}. Too wide: ${causes || 'unknown'}`, page: p.file, width: bad[0] <= 375 && bad.includes(375) ? 375 : bad[0] });
      }
    }
    const hoverSeen = new Map();
    for (const f of fails.hover) { if (!hoverSeen.has(f.key)) hoverSeen.set(f.key, Object.assign({}, f, { count: 0 })); hoverSeen.get(f.key).count++; }
    fails.hover = [...hoverSeen.values()].map(f => f.count > 1 ? Object.assign(f, {
      text: `${f.count} pages: the CSS rule ${f.key} only opens it when a mouse hovers`,
      html: `${f.count} pages: the CSS rule <code>${esc(f.key)}</code> only opens it when a mouse hovers` }) : f);
    sweeps.site = sweep;
    const checks = [
      { id: 'viewport', name: 'Every page tells phones its real width', term: 'Viewport', items: fails.viewport,
        visitor: 'On a real phone the whole page looks shrunk, like a laptop screen seen from across the room, and they have to pinch to read anything.',
        why: 'Without a viewport tag in the page’s head, a phone draws the page as if it were about 980 pixels wide and shrinks it to fit. The console’s preview can’t show this, because it only happens on real phones.' },
      { id: 'overflow', name: 'Nothing is cut off or scrolls sideways', term: 'Fluid layout', items: fails.overflow,
        visitor: 'The page slides sideways under their thumb, and anything past the right edge, like links and prices, is out of reach.',
        why: 'A box with a fixed width in pixels can’t shrink. Fluid layouts use percentages and max-width instead, so each box fits whatever screen it’s on. This is the rule you found in DevTools.' },
      { id: 'tap', name: 'Links and buttons are big enough to tap', term: 'Tap target', items: fails.tap,
        visitor: 'Small links sit close together, so their thumb keeps hitting the wrong one.',
        why: 'On a touch screen, anything you tap should be at least 44 by 44 pixels. The console checks this at 375 and 768 pixels and outlines the small ones in orange.' },
      { id: 'text', name: 'Form text is at least 16 pixels', term: 'Readable form text', items: fails.text,
        visitor: 'Tapping a field on the order form makes an iPhone zoom in, and the page jumps around while they type.',
        why: 'iPhones zoom in on any form field with text smaller than 16 pixels. Setting the fields’ text to 16 pixels or more stops it.' },
      { id: 'hover', name: 'Menus open with a tap, not only on hover', term: 'Touch-friendly menus', items: fails.hover,
        visitor: 'Tapping Our Menu goes straight to the menu page, and the dropdown with Breads, Pastries and Cakes never opens.',
        why: 'A touch screen has no hover, so anything that only opens when a mouse hovers can’t be opened at all. It needs to open with a tap or a click as well.' }
    ].map(c => ({ ...c, pass: c.items.length === 0 }));

    const designResult = await checkDesign(probe);
    const score = checks.filter(c => c.pass).length;
    const now = Date.now();
    state.lastRun = {
      at: now, startedAt, score, total: checks.length,
      checks: checks.map(c => ({ id: c.id, name: c.name, term: c.term, why: c.why, visitor: c.visitor, pass: c.pass, items: c.items.map(i => i.text), links: c.items.map(i => ({ text: i.text, html: i.html || null, page: i.page, width: i.width })) })),
      design: designResult, pages, siteLinks, rowNeed, sweep
    };
    const cr = state.changeRequest || (state.changeRequest = {});
    const allGood = score === checks.length && designResult.status === 'match';
    // Rosa's request adds Gift Cards to the design, so run again straight away to check the design with it.
    if (allGood && !cr.openedAt) { cr.openedAt = now; rerunQueued = true; }
    else if (allGood && cr.openedAt && !cr.doneAt && (design.phoneLinks || {})['Gift Cards'] && siteLinks.includes('Gift Cards')) cr.doneAt = now;
    const last = state.history[state.history.length - 1];
    const entry = { at: now, score, design: designResult.status, request: cr.doneAt ? 'done' : cr.openedAt ? 'open' : 'locked' };
    if (!last || last.score !== entry.score || last.design !== entry.design || last.request !== entry.request) state.history.push(entry);
    if (state.history.length > 40) state.history = state.history.slice(-40);
    await post('/api/state', state);
    showBanner(SERVER ? '' : $('#banner').innerHTML);
  }
}

/* ---------- drawing on the visible frames ---------- */
function overlayFor(doc) {
  let ov = doc.getElementById('__mcOverlay');
  if (!ov) {
    ov = doc.createElement('div');
    ov.id = '__mcOverlay';
    ov.setAttribute('style', 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483647;font:600 11px -apple-system,Segoe UI,Roboto,Arial,sans-serif;');
    doc.body.appendChild(ov);
  }
  return ov;
}
function drawOverlay(iframe) {
  const doc = iframe.contentDocument;
  if (!doc || !doc.body) return null;
  const ov = overlayFor(doc);
  ov.innerHTML = '';
  ov.style.display = 'none';
  const m = measure(doc);
  ov.style.display = '';
  if (!view.outlines) return m;
  const vw = m.vw;
  const box = (r, color, label, opts = {}) => {
    const d = doc.createElement('div');
    d.setAttribute('style', `position:absolute;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border:${opts.dashed ? '2px dashed' : '2px solid'} ${color};border-radius:3px;background:${opts.fill || 'transparent'};box-sizing:border-box;`);
    if (label) {
      const t = doc.createElement('span');
      t.textContent = label;
      t.setAttribute('style', `position:absolute;left:-2px;top:-17px;background:${color};color:#fff;padding:1px 5px;border-radius:3px;white-space:nowrap;`);
      d.appendChild(t);
    }
    ov.appendChild(d);
  };
  for (const s of m.small) box(s.el.getBoundingClientRect(), '#f08c00', null, { fill: 'rgba(240,140,0,.10)' });
  for (const s of m.smallText) box(s.el.getBoundingClientRect(), '#f08c00', `${s.size}px text`, { fill: 'rgba(240,140,0,.10)' });
  for (const c of m.causes) box(c.el.getBoundingClientRect(), '#e0362c', 'Wider than the screen', { dashed: true });
  let labelled = 0;
  const tops = [];
  for (const c of m.cutoff) {
    const r = c.el.getBoundingClientRect();
    if (c.full) {
      if (c.dup) continue;
      let y = Math.max(0, r.top);
      while (tops.some(t => Math.abs(t - y) < 19)) y += 19;
      tops.push(y);
      const tag = doc.createElement('div');
      tag.textContent = '→ ' + c.desc.replace(/^the /, '');
      tag.setAttribute('style', `position:absolute;right:0;top:${y}px;max-width:70%;background:#e0362c;color:#fff;padding:2px 6px;border-radius:3px 0 0 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`);
      ov.appendChild(tag);
    } else {
      box(r, '#e0362c', labelled < 5 && !c.dup ? 'Cut off' : null, { fill: 'rgba(224,54,44,.08)' });
      labelled++;
    }
  }
  const edge = doc.createElement('div');
  if (m.scrolls || m.cutoff.length) {
    edge.setAttribute('style', `position:absolute;top:0;bottom:0;left:${vw - 4}px;width:4px;background:#e0362c;`);
    ov.appendChild(edge);
  }
  return m;
}
const overlayPending = new Map();
function scheduleOverlay(iframe) {
  if (overlayPending.get(iframe)) return;
  overlayPending.set(iframe, true);
  requestAnimationFrame(() => {
    overlayPending.set(iframe, false);
    const m = drawOverlay(iframe);
    if (iframe.id === 'dragFrame') { lastDragMeasure = m; renderCutoff(m); }
  });
}
function hookFrame(iframe) {
  const doc = iframe.contentDocument;
  if (!doc || !doc.defaultView || doc.__mcHooked) return;
  doc.__mcHooked = true;
  doc.defaultView.addEventListener('scroll', () => scheduleOverlay(iframe), { passive: true });
  doc.defaultView.addEventListener('resize', () => scheduleOverlay(iframe));
  doc.addEventListener('click', () => setTimeout(() => scheduleOverlay(iframe), 450), true);
}

async function loadDisplay(iframe) {
  await loadInto(iframe, frameSrc(view.source, view.page));
  await settle(iframe);
  hookFrame(iframe);
  scheduleOverlay(iframe);
}
function layoutDrag() {
  const vpEl = $('#dragViewport'), dev = $('#dragDevice'), fr = $('#dragFrame');
  const avail = vpEl.clientWidth - 28 - 14;
  const shownH = vpEl.clientHeight - 28;
  const scale = Math.min(1, avail / view.width);
  const frameH = Math.round(shownH / scale);
  fr.style.width = view.width + 'px';
  fr.style.height = frameH + 'px';
  dev.style.width = view.width + 'px';
  dev.style.height = frameH + 'px';
  dev.style.transform = `scale(${scale})`;
  dev.dataset.scale = scale;
  $('#widthNum').textContent = view.width;
  $('#widthKind').textContent = kind(view.width);
  $('#widthRange').value = view.width;
  scheduleOverlay(fr);
}
function layoutThree() {
  for (const mini of document.querySelectorAll('.mini')) {
    const w = Number(mini.dataset.w);
    const avail = mini.parentElement.clientWidth;
    const scale = avail / w;
    const shownH = 520;
    mini.style.height = shownH + 'px';
    const fr = $('iframe', mini);
    fr.style.width = w + 'px';
    fr.style.height = Math.round(shownH / scale) + 'px';
    fr.style.transform = `scale(${scale})`;
    scheduleOverlay(fr);
  }
}
function refreshDisplay(reload) {
  $('#openTab').href = `../${view.source}/${view.page}`;
  renderZones();
  if (view.tab === 'drag') {
    if (reload) loadDisplay($('#dragFrame')).then(layoutDrag); else layoutDrag();
  } else {
    const frames = [...document.querySelectorAll('.mini iframe')];
    if (reload) Promise.all(frames.map(f => loadDisplay(f))).then(layoutThree); else layoutThree();
  }
}
function setWidth(w) {
  view.width = Math.max(MIN_W, Math.min(MAX_W, Math.round(w)));
  layoutDrag();
}

/* ---------- rendering the panels ---------- */
function showBanner(text) { const b = $('#banner'); b.innerHTML = text; b.hidden = !text; }
function setRunning(on) {
  const c = $('#checkCount');
  if (on) { c.textContent = '…'; c.className = 'count'; }
}
function badge(text, cls) { return `<span class="badge ${cls || ''}">${text}</span>`; }

// The learner has saved a design that the site hasn't caught up with yet: nothing in site/ changed since the save.
function designPending() {
  const run = state.lastRun;
  if (!SERVER || !state.designSavedAt || !lastVersion || !lastVersion.site) return false;
  if (run && run.design && run.design.status === 'match') return false;
  return lastVersion.site < state.designSavedAt;
}
const unreadRequest = () => { const cr = state.changeRequest || {}; return !!(cr.openedAt && !cr.readAt); };

function renderBadges() {
  const run = state.lastRun;
  const cr = state.changeRequest || {};
  const out = [];
  if (!run) out.push(badge('Checking…'));
  else {
    const d = run.design;
    out.push(d.status === 'unset' ? badge(cr.openedAt && !(design.phoneLinks || {})['Gift Cards'] ? 'Your design: Gift Cards to place' : 'Your design: not decided yet', cr.openedAt ? 'warn' : '')
      : designPending() ? badge('Design saved, not built yet', 'warn')
      : d.status === 'match' ? badge('Matches your design', 'good') : badge('Doesn’t match your design yet', 'bad'));
    out.push(badge(`Responsive checks ${run.score}/${run.total}`, run.score === run.total ? 'good' : 'bad'));
  }
  out.push(state.diagnosis ? badge('Diagnosed in DevTools', 'good') : badge('DevTools: to do'));
  if (cr.openedAt) out.push(cr.doneAt ? badge('Rosa’s request done', 'good') : badge(unreadRequest() ? 'New message from Rosa' : 'Rosa’s request: open', 'warn'));
  if (run && run.score === run.total && run.design.status === 'match' && cr.doneAt && state.diagnosis) out.push(badge('Ready to submit', 'ready'));
  $('#badges').innerHTML = out.join('');
}

/* What to do now, worked out from where the learner is. */
function nextStep() {
  const run = state.lastRun, cr = state.changeRequest || {};
  if (!state.introReadAt) return { t: 'Read Rosa’s message and her numbers on what visitors do on each device.', p: 'rosa', a: 'Open Rosa’s message' };
  if (!run) return { t: 'The console is running its first checks. This takes a few seconds.' };
  const d = run.design;
  if (cr.openedAt && !cr.doneAt) {
    if (!cr.readAt) return { t: 'Rosa has sent you a new message.', p: 'rosa', a: 'Read it' };
    if (d.status === 'unset') return { t: 'Decide where Gift Cards goes on a phone, check that your breakpoint still fits the longer row, then save your design.', p: 'design', a: 'Open Your design' };
    if (designPending()) return { t: 'Ask your agent to build Rosa’s Gift Cards page and add it to the navigation, following your saved design.' };
    if (d.status !== 'match') return { t: 'The site doesn’t match your updated design yet. See what’s different, then tell your agent.', p: 'design', a: 'Open Your design' };
    if (run.score < run.total) return { t: 'Some responsive checks fail again since the change. Fix them before Rosa’s request counts as done.', p: 'checks', a: 'Open Checks' };
    return { t: 'Rosa’s request isn’t done yet. The Gift Cards link needs to open a Gift Cards page in site/, placed where your design says.', p: 'design', a: 'Open Your design' };
  }
  if (d.status === 'unset') return { t: 'Make your three design decisions and press Save my design.', p: 'design', a: 'Open Your design' };
  if (designPending()) return { t: 'Ask your agent to build your design from design.json. The preview on the left updates as it works.' };
  if (d.status !== 'match') return { t: 'The site doesn’t match your design yet. See what’s different, then tell your agent.', p: 'design', a: 'Open Your design' };
  if (!state.diagnosis) return { t: 'Your design is built, but the site still breaks on phones. Find out why with Chrome DevTools.', p: 'diag', a: 'Open DevTools' };
  if (run.score < run.total) {
    const left = run.checks.filter(c => !c.pass).length;
    return { t: `Work through the responsive checks one at a time. ${left} still ${left === 1 ? 'fails' : 'fail'}.`, p: 'checks', a: 'Open Checks' };
  }
  if (cr.doneAt) return { t: 'Everything passes. Publish your console and submit your link.', done: true };
  return { t: 'Everything passes. Rosa will be in touch shortly.' };
}
function renderNext() {
  const n = nextStep();
  const el = $('#next');
  el.className = 'next' + (n.done ? ' done' : '');
  el.innerHTML = `<b>${n.done ? 'Done' : 'Next step'}</b>${n.t}${n.p && n.p !== view.panel ? ` <a data-go="${n.p}">${n.a || 'Open'}</a>` : ''}`;
}

function renderTabs() {
  for (const b of document.querySelectorAll('#ptabs button')) b.classList.toggle('on', b.dataset.p === view.panel);
  for (const sec of document.querySelectorAll('.pbody > section')) sec.hidden = sec.id !== 'p-' + view.panel;
  $('#rosaDot').hidden = !(unreadRequest() || !state.introReadAt);
  const run = state.lastRun;
  const dc = $('#designCount');
  if (!run || run.design.status === 'unset') { dc.textContent = ''; dc.className = 'count'; }
  else if (designPending()) { dc.textContent = 'not built'; dc.className = 'count warn'; }
  else if (run.design.status === 'match') { dc.textContent = '✓'; dc.className = 'count good'; }
  else { const d = run.design; dc.textContent = `${d.items.filter(i => i.pass).length}/${d.items.length}`; dc.className = 'count bad'; }
  const cc = $('#checkCount');
  if (run && !running) { cc.textContent = `${run.score}/${run.total}`; cc.className = 'count ' + (run.score === run.total ? 'good' : 'bad'); }
  const gc = $('#diagCount');
  gc.textContent = state.diagnosis ? '✓' : ''; gc.className = 'count' + (state.diagnosis ? ' good' : '');
  $('#toast').hidden = !unreadRequest() || view.panel === 'rosa';
}
function markRead() {
  let changed = false;
  if (!state.introReadAt) { state.introReadAt = Date.now(); changed = true; }
  const cr = state.changeRequest || {};
  if (cr.openedAt && !cr.readAt) { cr.readAt = Date.now(); changed = true; }
  if (changed) post('/api/state', state);
}
function switchPanel(p) {
  view.panel = p;
  if (p === 'rosa') markRead();
  renderTabs(); renderNext(); renderBadges();
  $('.pbody').scrollTop = 0;
}

function renderInbox() {
  const cr = state.changeRequest || {};
  let html = '';
  if (cr.openedAt) {
    html += `<div class="msg ${cr.doneAt ? '' : 'new'}"><div class="from">From Rosa · ${cr.doneAt ? 'done' : 'new request'}</div>
      <p>This looks great on my phone, thank you! One more thing. We start selling gift cards next week, and most gift cards get bought on phones.</p>
      <p>Can you add a <strong>Gift Cards</strong> page and put it in the navigation, so people find it easily on a phone? The page only needs a short paragraph, three amounts ($25, $50 and $100) and a Buy button that goes to Order Online for now.</p>
      ${cr.doneAt ? '' : '<p class="note">Decide where Gift Cards goes in <strong>Your design</strong> before your agent builds it. One more link makes the laptop row longer, so check your breakpoint too.</p>'}</div>`;
  }
  html += `<div class="msg"><div class="from">From Rosa Alvarez, owner of Maple &amp; Crumb</div>
    <p>Our website was built years ago on a laptop, and now most people find us on their phones. On my phone the site is tiny, you have to scroll sideways, and the dropdown under Our Menu won’t open at all.</p>
    <p>Can you make it work on phones and tablets without losing anything on the laptop version? I’ve put what people do on each device below, so you can decide what matters most.</p>
    <details open><summary>What visitors do on each device</summary>
      <table><tr><th>Page</th><th>Phone visits</th><th>Laptop visits</th></tr>
      <tr><td>Our Menu</td><td>38%</td><td>29%</td></tr><tr><td>Visit Us (hours, address)</td><td>27%</td><td>12%</td></tr>
      <tr><td>Order Online</td><td>21%</td><td>34%</td></tr><tr><td>Our Story</td><td>9%</td><td>19%</td></tr><tr><td>Home only</td><td>5%</td><td>6%</td></tr></table>
      <p class="note">About 7 in 10 visits come from phones. On the menu page, phone visitors mostly check prices and allergens, and they rarely read the descriptions.</p>
    </details></div>`;
  $('#inbox').innerHTML = html;
}

function renderChecks() {
  const run = state.lastRun;
  const intro = $('#checksIntro');
  if (!run) { intro.innerHTML = ''; $('#checks').innerHTML = '<p class="muted">Running the checks for the first time…</p>'; return; }
  const built = run.design.status === 'match';
  intro.innerHTML = `<p class="intro">Each check tests one responsive idea on every page, at every width from 320 to 1440 pixels. They rerun whenever a file in <code>site/</code> changes.</p>
    ${run.score === run.total ? '<p class="intro tip">All five pass, so nothing is cut off or hard to use at any width from 320 to 1440 pixels.</p>'
      : built ? '<p class="intro tip">Work through them one at a time. Read what a phone visitor notices and the idea behind it, then ask your agent to fix just that one and watch what changes.</p>'
      : '<p class="intro tip">Build your design first. It reworks the header and the Our Menu page, so some of these may start passing on their own.</p>'}`;
  $('#checks').innerHTML = run.checks.map((ch, i) => `
    <div class="check ${ch.pass ? 'pass' : 'fail'}">
      <div class="head"><span class="icon">${ch.pass ? '✓' : '✕'}</span><div class="name">${ch.name}</div></div>
      ${ch.pass ? '' : `<div class="visitor"><b>What a phone visitor notices:</b> ${ch.visitor || ''}</div>`}
      <div class="idea"><b>The idea: ${ch.term}.</b> ${ch.why}</div>
      ${ch.pass ? '' : `<details><summary>Where it happens (${ch.links.length})</summary><ul class="where">${ch.links.map((l, j) => `<li><a data-c="${i}" data-l="${j}">${l.html || esc(l.text)}</a></li>`).join('')}</ul>
        <p>Click one to jump there. To see the code behind it, open the page in its own tab, right-click the outlined part and choose <strong>Inspect</strong>.</p></details>`}
    </div>`).join('');
  for (const a of document.querySelectorAll('#checks a[data-c]')) {
    a.addEventListener('click', () => {
      const l = run.checks[a.dataset.c].links[a.dataset.l];
      goTo(l.page, l.width);
    });
  }
}
function goTo(page, width, source) {
  view.page = page;
  view.source = source || 'site';
  setSeg('#sourceSeg', 'source', view.source);
  if (view.tab !== 'drag') switchTab('drag');
  view.width = width || view.width;
  $('#pageSelect').value = page;
  refreshDisplay(true);
}
function renderPageSelect() {
  const sel = $('#pageSelect');
  const cur = view.page;
  sel.innerHTML = pages.map(p => `<option value="${esc(p.file)}">${esc(p.name)}</option>`).join('');
  sel.value = pages.some(p => p.file === cur) ? cur : 'index.html';
}
function renderZones() {
  const z = $('#zones');
  const data = (sweeps[view.source] || {})[view.page];
  const pct = w => ((w - MIN_W) / (MAX_W - MIN_W)) * 100;
  let html = '';
  if (data) {
    for (const [w, bad] of data) if (bad) html += `<span class="z" style="left:${Math.max(0, pct(w - 20))}%;width:${pct(w + 20) - pct(w - 20)}%"></span>`;
    z.classList.remove('unknown');
  } else z.classList.add('unknown');
  if (Number.isFinite(design.breakpoint)) html += `<span class="bp" style="left:calc(${pct(design.breakpoint)}% - 1px)" title="Your breakpoint: ${design.breakpoint}px"></span>`;
  z.innerHTML = html;
}
function renderCutoff(m) {
  const el = $('#cutoffList'), sum = $('#cutoffSummary');
  if (!m) { el.innerHTML = ''; sum.textContent = 'What’s cut off at this width'; sum.className = ''; return; }
  const where = `${pageName(view.page)} at ${view.width}px${view.source === 'original' ? ' (original)' : ''}`;
  const cut = uniq(m.cutoff.map(c => c.desc));
  const wide = uniq(m.causes.map(c => c.desc));
  const parts = [];
  if (!cut.length && !m.scrolls) { sum.textContent = `Nothing is cut off on ${where}`; sum.className = 'ok'; }
  else {
    sum.textContent = cut.length ? `${cut.length} thing${cut.length === 1 ? ' is' : 's are'} cut off on ${where}` : `${where} scrolls sideways`;
    sum.className = 'bad';
    parts.push(`<ul>${cut.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`);
    if (wide.length) parts.push(`<div class="muted">Wider than the screen, so it pushes things off: ${wide.slice(0, 4).map(esc).join(', ')}</div>`);
  }
  if (m.small.length) parts.push(`<div class="muted">Orange: ${m.small.length} link${m.small.length === 1 ? '' : 's'} or button${m.small.length === 1 ? '' : 's'} smaller than 44 by 44 pixels.</div>`);
  el.innerHTML = parts.join('') || '<p class="muted">Drag the width to see what breaks.</p>';
}

/* ---------- your design ---------- */
function optButtons(name, opts, value) {
  return `<span class="opts">${opts.map(([v, t]) => `<button type="button" data-name="${esc(name)}" data-v="${v}" class="${value === v ? 'on' + (v === 'hidden' ? ' no' : '') : ''}">${t}</button>`).join('')}</span>`;
}
const SAMPLE = { Item: 'Country sourdough', Description: 'Slow-fermented for 36 hours, with a crisp crust', Allergens: 'Wheat', Size: '800 g loaf', Price: '$8.00', 'Baked on': 'Every day' };
// A rough sketch of the choices, so each click shows something before the agent builds the real thing.
function sketch(d) {
  const labels = designLabels();
  const pl = d.phoneLinks || {};
  const vis_ = labels.filter(l => pl[l] === 'visible');
  const menu = labels.filter(l => pl[l] === 'menu');
  const undecided = labels.filter(l => !pl[l]);
  const bottom = d.visibleLinksPosition === 'bottom';
  const chip = l => `<span class="sk-link">${esc(l)}</span>`;
  const nav = `<div class="sketch"><span class="cap">Home on a phone</span>
    <div class="sk-head">${menu.length ? '<span class="sk-burger">☰</span>' : ''}<span class="sk-logo">Maple &amp; Crumb</span>${!bottom ? vis_.map(chip).join('') : ''}</div>
    ${menu.length ? `<div class="sk-drawer">The ☰ menu opens:${menu.map(l => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
    <div class="sk-body">${undecided.length ? `<span class="sk-none">Not decided yet: ${undecided.map(esc).join(', ')}</span>` : '· · · page content · · ·'}</div>
    ${bottom && vis_.length ? `<div class="sk-bar">${vis_.map(chip).join('')}</div>` : ''}</div>`;
  const mc = d.menuCard || {};
  const on = FIELDS.filter(f => f !== 'Item' && mc[f] === 'card');
  const tap = FIELDS.filter(f => mc[f] === 'tap');
  const skip = FIELDS.filter(f => mc[f] === 'hidden');
  const left = FIELDS.filter(f => f !== 'Item' && !mc[f]);
  const card = `<div class="sketch"><span class="cap">A menu card on a phone</span>
    <div class="sk-card"><div class="it">${SAMPLE.Item}</div>
      ${on.map(f => `<div class="f"><em>${f}:</em> ${esc(SAMPLE[f])}</div>`).join('')}
      ${tap.length ? `<span class="tapbtn">Details ▾</span><div class="tapped"><em class="muted">After a tap:</em>${tap.map(f => `<div class="f"><em>${f}:</em> ${esc(SAMPLE[f])}</div>`).join('')}</div>` : ''}
    </div>
    <div class="sk-body">${skip.length ? `<span class="sk-none">Not on phones: ${skip.join(', ')}</span><br>` : ''}${left.length ? `<span class="sk-none">Not decided yet: ${left.join(', ')}</span>` : ''}</div></div>`;
  return `<div class="sketchwrap">${nav}${card}</div>`;
}
function renderDesignForm() {
  if (!draft) draft = JSON.parse(JSON.stringify(design || {}));
  draft.phoneLinks = draft.phoneLinks || {};
  draft.menuCard = draft.menuCard || {};
  const ro = !SERVER;
  const labels = designLabels();
  const anyVisible = Object.values(draft.phoneLinks).includes('visible');
  const html = `
    <p class="muted" style="margin:0 0 8px">A rough sketch of your choices so far. Your agent builds the real thing.</p>
    ${sketch(draft)}
    <div class="dgroup"><h3>1. Which links stay on screen on a phone</h3><p class="hint">On a laptop, every link fits in one row across the top. A phone is far too narrow for that, so most sites keep a few links on screen and move the rest into a menu that opens with a ☰ button. Choose where each link goes on a phone. Laptops always show every link.</p>
      ${labels.map(l => `<div class="drow"><span class="lbl">${esc(l)}</span>${optButtons('link:' + l, LINK_OPTS, draft.phoneLinks[l])}</div>`).join('')}
      ${anyVisible ? `<div class="drow" style="margin-top:8px"><span class="lbl">On-screen links sit</span>${optButtons('pos', [['top', 'At the top'], ['bottom', 'In a bottom bar']], draft.visibleLinksPosition)}</div>` : ''}
    </div>
    <div class="dgroup"><h3>2. Your breakpoint: when the links move into the menu</h3><p class="hint">Picture a laptop window getting narrower. At some width the row of links stops fitting, and that’s where the site should switch to your phone navigation. Your breakpoint is that width in pixels. At your breakpoint and wider, visitors see the full row of links. Narrower than it, they see your phone navigation.</p>
      <p class="hint">Drag the width on the left to see where the row stops fitting, and set your breakpoint a little above it${rowNeed ? `. Right now the logo and links need about <strong>${rowNeed}px</strong> to sit in one row` : ''}.</p>
      <div class="bpline"><input type="number" id="bpInput" min="400" max="1280" step="1" value="${Number.isFinite(draft.breakpoint) ? draft.breakpoint : ''}" placeholder="e.g. 900"> px
      <button type="button" class="ghost" id="bpUse" style="margin:0">Use the current width (${view.width}px)</button></div>
    </div>
    <div class="dgroup"><h3>3. What a menu card shows on a phone</h3><p class="hint">Rosa’s menu is a table with six columns, far too wide for a phone. On phones, each item becomes a card instead. Choose what each card shows straight away, what appears only after tapping the card’s Details button, and what phones skip. Laptops keep the full table.</p>
      <div class="drow"><span class="lbl">Item</span><span class="muted">Always on the card</span></div>
      ${FIELDS.filter(f => f !== 'Item').map(f => `<div class="drow"><span class="lbl">${f}</span>${optButtons('field:' + f, FIELD_OPTS, draft.menuCard[f])}</div>`).join('')}
    </div>
    <div class="dgroup"><h3>Why you chose this</h3><textarea class="why" id="whyInput" placeholder="Optional. A sentence or two you can reuse when you submit.">${esc(draft.why || '')}</textarea></div>
    <div class="saveline"><button class="primary" id="saveDesign" ${ro ? 'disabled' : ''}>Save my design</button><span id="saveNote">${ro ? 'Read-only here. Saving works through npm start.' : dirty ? 'Not saved yet' : (design && (Number.isFinite(design.breakpoint) || Object.keys(design.phoneLinks || {}).length || Object.keys(design.menuCard || {}).length) ? 'Saved to design.json' : '')}</span></div>`;
  const scroller = $('.pbody'), keep = scroller ? scroller.scrollTop : 0;
  $('#designForm').innerHTML = html;
  if (scroller) scroller.scrollTop = keep;
  for (const b of document.querySelectorAll('#designForm .opts button')) {
    b.disabled = ro;
    b.addEventListener('click', () => {
      const [kindName, key] = b.dataset.name.split(/:(.*)/s);
      if (kindName === 'link') draft.phoneLinks[key] = b.dataset.v;
      else if (kindName === 'field') draft.menuCard[key] = b.dataset.v;
      else if (kindName === 'pos') draft.visibleLinksPosition = b.dataset.v;
      if (!Object.values(draft.phoneLinks).includes('visible')) draft.visibleLinksPosition = null;
      dirty = true;
      renderDesignForm();
    });
  }
  const bp = $('#bpInput');
  bp.disabled = ro;
  bp.addEventListener('input', () => { const v = parseInt(bp.value, 10); draft.breakpoint = Number.isFinite(v) ? v : null; dirty = true; $('#saveNote').textContent = 'Not saved yet'; });
  $('#bpUse').disabled = ro;
  $('#bpUse').addEventListener('click', () => { draft.breakpoint = view.width; dirty = true; renderDesignForm(); });
  $('#whyInput').disabled = ro;
  $('#whyInput').addEventListener('input', e => { draft.why = e.target.value; dirty = true; $('#saveNote').textContent = 'Not saved yet'; });
  $('#saveDesign').addEventListener('click', saveDesign);
}
async function saveDesign() {
  const clean = {
    phoneLinks: draft.phoneLinks || {},
    visibleLinksPosition: Object.values(draft.phoneLinks || {}).includes('visible') ? (draft.visibleLinksPosition || null) : null,
    breakpoint: Number.isFinite(draft.breakpoint) ? draft.breakpoint : null,
    menuCard: draft.menuCard || {},
    why: draft.why || ''
  };
  const ok = await post('/api/design', clean);
  if (!ok) { $('#saveNote').textContent = 'Could not save. Is npm start still running?'; return; }
  design = clean;
  draft = JSON.parse(JSON.stringify(clean));
  dirty = false;
  state.designSavedAt = Date.now();
  await post('/api/state', state);
  renderDesignForm();
  runAll();
}
function renderDesignResults() {
  const run = state.lastRun;
  const el = $('#designResults');
  if (!run) { el.innerHTML = ''; return; }
  const d = run.design;
  if (d.status === 'unset') {
    el.innerHTML = `<div class="results"><p class="muted">Still to decide: ${d.missing.map(esc).join('; ')}.</p></div>`;
    return;
  }
  if (designPending()) {
    el.innerHTML = `<div class="pending"><div class="box"><strong>Saved, but not built yet.</strong> Ask your agent to build your design from <code>design.json</code>. The preview on the left updates as it works, and then this panel compares the site with your choices.</div></div>`;
    return;
  }
  const head = d.status === 'match'
    ? '<p class="muted" style="margin:0 0 6px">The site matches your design. Drag across your breakpoint, open the ☰ menu, and tap a card’s Details button on the Our Menu page to see it at work.</p>'
    : '<p class="muted" style="margin:0 0 6px">The console compared the site with your design. Click a line to see it. Tell your agent what’s different, or change your design if you’ve changed your mind.</p>';
  el.innerHTML = `<div class="results">${head}${d.items.map((i, j) => `<div class="r ${i.pass ? 'pass' : 'fail'}"><span class="icon">${i.pass ? '✓' : '✕'}</span><a data-j="${j}" style="color:inherit;text-decoration:none;cursor:pointer">${esc(i.text)}</a></div>`).join('')}</div>`;
  for (const a of el.querySelectorAll('a[data-j]')) a.addEventListener('click', () => { const i = d.items[a.dataset.j]; goTo(i.page, i.width); });
}

/* ---------- diagnose one yourself ---------- */
let diagDrawn = '';
function renderDiag() {
  const el = $('#diag');
  const sig = JSON.stringify([state.diagnosis && state.diagnosis.at, SERVER]);
  if (sig === diagDrawn) return;
  diagDrawn = sig;
  if (state.diagnosis) {
    const d = state.diagnosis;
    const px = parseFloat((d.declaration.match(/(\d+(\.\d+)?)px/) || [])[1]);
    el.innerHTML = `<div class="diag"><div class="done"><strong>You found it:</strong> <code>${esc(d.selector)} { ${esc(d.declaration)} }</code>.</div>
      <p>A width in pixels can’t shrink${px > 375 ? `, so on a 375-pixel phone this photo alone is ${Math.round(px - 375)} pixels too wide` : ''}. Fluid layouts use <code>max-width: 100%</code> instead, which lets a box shrink to fit its screen. Keep this in mind when you reach the <strong>Fluid layout</strong> check.</p></div>`;
    return;
  }
  const ro = !SERVER;
  el.innerHTML = `<div class="diag">
    <p class="sub">The console shows <em>what</em> gets cut off. Chrome DevTools, which is built into Chrome, shows <em>why</em>, and it works on any website.</p>
    <p>Your task: find the one CSS rule that stops the <strong>photo of the loaf</strong> on Rosa’s original Home page from shrinking to fit a phone. <a class="ext" id="dShow" style="margin:0;cursor:pointer">Show me the photo</a></p>
    <ol class="steps">
      <li><a href="../original/index.html" target="_blank" rel="noopener">Open the original Home page in its own tab ↗</a></li>
      <li>Right-click the photo of the loaf and choose <strong>Inspect</strong>, near the bottom of the menu. DevTools opens beside the page, with the photo’s line of HTML highlighted.</li>
      <li>Find the <strong>Styles</strong> pane, next to or under that HTML. It lists the CSS rules for the photo. Look for the rule that sets a <code>width</code> in pixels.</li>
      <li>Type that rule’s selector (the text just above its opening <code>{</code>) and its width line here.</li>
    </ol>
    <label class="field"><span>The selector</span><input id="dSel" placeholder="for example .site-header" ${ro ? 'disabled' : ''}></label>
    <label class="field"><span>The width line</span><input id="dDecl" placeholder="for example width: 960px" ${ro ? 'disabled' : ''}></label>
    <button class="primary" id="dCheck" ${ro ? 'disabled' : ''}>Check my answer</button>
    <div id="dFeedback"></div>
    <div class="try"><strong>Try it (optional).</strong> In the Styles pane, click the pixel value, change it to 300px and press Enter. The photo shrinks straight away. Nothing is saved, so reloading the page puts it back.</div>
    <details><summary>Stuck in DevTools?</summary><ul>
      <li>If the menu has no <strong>Inspect</strong>, you clicked beside the photo. Right-click on the bread itself.</li>
      <li>If you can’t see the Styles pane, drag the edge of DevTools to make it wider. It sits beside or under the HTML.</li>
      <li>A rule with a line through it is overridden by another rule, so skip it.</li>
      <li>The keyboard shortcut also opens DevTools: <kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>I</kbd> on a Mac, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>I</kbd> on Windows.</li>
      <li>Your agent can guide you through DevTools, but it won’t name the rule for you.</li></ul></details>
  </div>`;
  $('#dShow').addEventListener('click', () => goTo(DIAG.page, DIAG.width, DIAG.source));
  $('#dCheck').addEventListener('click', checkDiagnosis);
}
function culprits(doc, el) {
  const win = doc.defaultView, out = [];
  const props = ['width', 'min-width', 'flex-basis', 'flex', 'grid-template-columns'];
  eachRule(doc, (r, media) => {
    if (media.length && !media.every(m => win.matchMedia(m).matches)) return;
    let hit = false;
    for (const part of splitSelectors(r.selectorText)) { try { if (el.matches(part)) { hit = true; break; } } catch (e) {} }
    if (!hit) return;
    for (const p of props) { const v = r.style.getPropertyValue(p); if (v && /\d(\.\d+)?px/.test(v)) out.push({ selector: r.selectorText, prop: p, value: norm(v) }); }
  });
  for (const p of props) { const v = el.style.getPropertyValue(p); if (v && /px/.test(v)) out.push({ selector: '(inline style)', prop: p, value: norm(v) }); }
  return out;
}
function diagSay(ok, text) { const f = $('#dFeedback'); if (f) f.innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}">${text}</div>`; }
async function checkDiagnosis() {
  const sel = norm($('#dSel').value), decl = norm($('#dDecl').value);
  const m = decl.match(/^([a-z-]+)\s*:\s*([^;{}]+?)\s*;?$/i);
  if (!sel) return diagSay(false, 'Type the selector you see just above the rule’s opening <code>{</code> in the Styles pane.');
  if (!m) return diagSay(false, 'Type the property and its value together, as the Styles pane shows them, like <code>width: 960px</code>.');
  const probe = $('#probe');
  let list = await withProbe(async () => {
    await loadInto(probe, frameSrc(DIAG.source, DIAG.page)); await settle(probe); await sizeFrame(probe, DIAG.width, 800);
    const el = probe.contentDocument.querySelector(DIAG.selector);
    if (!el) return { mine: [], around: [] };
    const around = [];
    for (let a = el.parentElement; a && a.tagName !== 'BODY'; a = a.parentElement) around.push(...culprits(probe.contentDocument, a));
    return { mine: culprits(probe.contentDocument, el), around };
  });
  const around = list.around;
  list = list.mine;
  const prop = m[1].toLowerCase(), val = m[2].toLowerCase().replace(/\s+/g, '');
  const nsel = low(sel);
  const selOk = c => splitSelectors(c.selector).some(p => { const np = low(p); return np === nsel || np.endsWith(' ' + nsel) || np.endsWith('>' + nsel); });
  const hit = list.find(c => c.prop === prop && c.value.toLowerCase().replace(/\s+/g, '') === val && selOk(c));
  if (hit) {
    state.diagnosis = { at: Date.now(), page: DIAG.page, pageName: pageName(DIAG.page), width: DIAG.width, source: DIAG.source, element: DIAG.desc, selector: hit.selector, declaration: `${hit.prop}: ${hit.value}` };
    await post('/api/state', state);
    renderAll();
    return;
  }
  if (list.find(c => c.prop === prop && c.value.toLowerCase().replace(/\s+/g, '') === val)) diagSay(false, 'That width is right, but the selector doesn’t match. Copy the text just above that rule’s opening <code>{</code>.');
  else if (around.find(c => c.prop === prop && c.value.toLowerCase().replace(/\s+/g, '') === val)) diagSay(false, 'That rule sizes a box <em>around</em> the photo, not the photo itself. Right-click on the bread itself, so Inspect highlights the photo’s <code>&lt;img&gt;</code> line.');
  else if (list.find(selOk)) diagSay(false, 'That’s the right rule. Now copy its line that sets a width in pixels, like <code>width: 960px</code>.');
  else diagSay(false, 'Not quite. Check that you inspected the photo itself, then look for a rule that sets a <code>width</code> in pixels. Skip any line that’s crossed out.');
}

function renderHistory() {
  const h = state.history || [];
  if (!h.length) { $('#history').innerHTML = '<p class="muted">Each time the results change, they’re added here.</p>'; return; }
  $('#history').innerHTML = `<div class="hist">${h.map((e, i) => `${i ? '<span class="arrow">→</span>' : ''}<span class="h ${e.score === 5 && e.design === 'match' ? 'good' : ''}" title="${new Date(e.at).toLocaleString()}">${e.score}/5${e.design === 'match' ? ' · design ✓' : ''}${e.request === 'done' ? ' · request ✓' : ''}</span>`).join('')}</div>`;
}
function renderAll() {
  renderBadges(); renderInbox(); renderChecks(); renderDesignForm(); renderDesignResults(); renderDiag(); renderHistory(); renderZones(); renderTabs(); renderNext();
}

/* ---------- controls ---------- */
function setSeg(sel, key, value) { for (const b of document.querySelectorAll(`${sel} button`)) b.classList.toggle('on', b.dataset[key] === value); }
function switchTab(tab) {
  view.tab = tab;
  setSeg('#tabs', 'tab', tab);
  $('#dragView').hidden = tab !== 'drag';
  $('#threeView').hidden = tab !== 'three';
  refreshDisplay(true);
}
function wire() {
  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => switchTab(b.dataset.tab));
  for (const b of document.querySelectorAll('#ptabs button')) b.addEventListener('click', () => switchPanel(b.dataset.p));
  $('#next').addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (a) switchPanel(a.dataset.go); });
  $('#toastOpen').addEventListener('click', () => switchPanel('rosa'));
  for (const b of document.querySelectorAll('#sourceSeg button')) b.addEventListener('click', () => { view.source = b.dataset.source; setSeg('#sourceSeg', 'source', view.source); refreshDisplay(true); });
  $('#pageSelect').addEventListener('change', e => { view.page = e.target.value; refreshDisplay(true); });
  $('#outlineToggle').addEventListener('change', e => { view.outlines = e.target.checked; refreshDisplay(false); });
  $('#widthRange').addEventListener('input', e => setWidth(Number(e.target.value)));
  for (const b of document.querySelectorAll('.presets button')) b.addEventListener('click', () => setWidth(Number(b.dataset.w)));
  $('#rerun').addEventListener('click', () => { runAll(); refreshDisplay(true); });
  const handle = $('#dragHandle');
  handle.addEventListener('pointerdown', e => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = view.width, scale = Number($('#dragDevice').dataset.scale) || 1;
    const move = ev => setWidth(startW + (ev.clientX - startX) / scale);
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
  window.addEventListener('resize', () => refreshDisplay(false));
}

function onVersion(v) {
  if (!v) return;
  const prev = lastVersion;
  lastVersion = v;
  if (prev && (v.site !== prev.site || v.design !== prev.design)) {
    if (v.design !== prev.design && !dirty) draft = null;
    runAll();
    if (v.site !== prev.site) refreshDisplay(true);
  }
}
// The server pushes a message whenever a file in site/ or design.json changes. Pushed messages
// arrive even when this tab is in the background, where timers are slowed down.
function listen() {
  let es;
  try { es = new EventSource('/api/events'); } catch (e) { return poll(); }
  es.onmessage = e => { try { onVersion(JSON.parse(e.data)); } catch (err) {} };
}
async function poll() {
  onVersion(await fetchJSON('/api/version'));
  setTimeout(poll, 1500);
}

async function init() {
  wire();
  const v = await fetchJSON('/api/version');
  SERVER = !!(v && typeof v.site === 'number');
  lastVersion = v;
  if (!SERVER) showBanner('Shared view. The checks run live in your browser, but saving your design and the diagnosis only work through <code>npm start</code>.');
  const saved = await fetchJSON('state.json');
  if (saved && typeof saved === 'object') state = Object.assign(state, saved);
  state.history = state.history || [];
  state.changeRequest = state.changeRequest || {};
  if (state.lastRun && state.lastRun.pages) pages = state.lastRun.pages;
  if (state.lastRun && state.lastRun.siteLinks) siteLinks = state.lastRun.siteLinks;
  if (state.lastRun && state.lastRun.sweep) sweeps.site = state.lastRun.sweep;
  design = (await fetchJSON('../design.json')) || {};
  draft = JSON.parse(JSON.stringify(design));
  view.panel = !SERVER ? 'checks' : !state.introReadAt ? 'rosa' : (nextStep().p || 'design');
  const asked = location.hash.slice(1);
  if (['rosa', 'design', 'diag', 'checks'].includes(asked)) view.panel = asked;
  if (view.panel === 'rosa' && SERVER) markRead();
  renderPageSelect();
  renderAll();
  refreshDisplay(true);
  await runAll();
  sweeps.original = await withProbe(() => sweepSource('original', $('#probe'), DEFAULT_PAGES));
  renderZones();
  if (SERVER) listen();
}
init();

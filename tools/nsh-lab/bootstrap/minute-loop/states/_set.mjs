// Shared setup for the settings-zone discovery states.
// Every state opens the settings window, walks the nav to one page, then reaches the sub-state the cell names.
// The surface is found without a role attribute: the settings window is a plain div in React (data-settings-view,
// no role="dialog"), so the search field inside it is the anchor and its widest panel ancestor is the clip.
import { openSidebar } from './_disc-lib.mjs';
import { DEEP_DOM } from './_reach-dom.mjs';

export const SESSION_URL = '/';

export const HELPERS = `
${DEEP_DOM}
const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
const vis = e => { if (!e) return false; const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05; };
const SEARCH = () => [...deepElements('input,[role="searchbox"],[role="textbox"]')].find(e => vis(e) && [e.getAttribute('placeholder'), e.getAttribute('aria-label')].some(name => /^search settings$/i.test((name || '').trim())));
const surf = () => {
  const surface = e => vis(e) && e.clientWidth > 250 && e.clientHeight > 280;
  const direct = [...deepElements('[data-settings-view], [data-testid$="-settings-view"]')].find(surface);
  if (direct) return direct;
  const s = SEARCH();
  const close = [...deepElements('[aria-label]')].find(e => vis(e) && /^close settings$/i.test(e.getAttribute('aria-label')));
  const dialog = [...deepElements('[role="dialog"],[aria-modal="true"]')].find(e => surface(e) && (deepContains(e, s) || deepContains(e, close)));
  if (dialog && dialog.clientWidth < innerWidth * 0.99 && dialog.clientHeight < innerHeight * 0.99) return dialog;
  if (close && innerWidth <= 700) {
    for (let e = deepParent(close); e && e !== document.body; e = deepParent(e)) {
      if (surface(e) && (!s || deepContains(e, s))) return e;
    }
  }
  for (let e = s && deepParent(s); e && e !== document.body; e = deepParent(e)) {
    const r = e.getBoundingClientRect();
    if (surface(e) && r.width > 300 && r.height > 380 && r.width < innerWidth * 0.99) return e;
  }
  return innerWidth <= 700 && dialog ? dialog : document.body;
};
const dlg = () => { const d = surf(); return d === document.body ? null : d; };
const CLICKABLE = 'button,[role="button"],[role="tab"],a,input,select,textarea,[role="checkbox"],[role="switch"],[role="menuitem"],[role="option"]';
const all = t => {
  const d = dlg(); if (!d) return [];
  const out = [];
  for (const e of d.querySelectorAll('*')) {
    const n = norm(e.getAttribute('aria-label') || '');
    const own = norm([...e.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join(' '));
    const x = norm(e.innerText || '');
    const click = e.matches(CLICKABLE);
    const rank = n === t ? 0 : x === t ? 1 : own === t ? 2 : (click && x.startsWith(t)) ? 3 : -1;
    if (rank < 0) continue;
    const r = e.getBoundingClientRect();
    out.push([rank, r.width * r.height, e]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
};
const present = t => all(t).some(vis);
const scrollTo = t => { const l = all(t).filter(vis); const e = l.find(x => x.matches(CLICKABLE)) || l[0]; if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); return !!e; };
const point = t => { const l = all(t).filter(vis); const e = l.find(x => x.matches(CLICKABLE)) || l[0]; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; };
const rowByName = t => { const d = dlg(); if (!d) return null; const rows = [...d.querySelectorAll('[role="button"],[role="checkbox"],[role="switch"]')].filter(vis); return rows.find(e => norm(e.getAttribute('aria-label') || '') === t) || rows.find(e => norm(e.innerText || '') === t) || rows.find(e => norm(e.innerText || '').startsWith(t)) || null; };
const pressed = t => { const e = rowByName(t); return e ? e.getAttribute('aria-pressed') ?? e.getAttribute('aria-checked') ?? e.getAttribute('data-state') ?? null : null; };
const scrollBottom = () => { const d = dlg(); if (!d) return false; const scrollers = [d, ...d.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 20 && e.clientHeight > 200); for (const e of scrollers) e.scrollTop = e.scrollHeight; return true; };
`;

// The settings window's own box, a few px wide of it: the backdrop never enters the comparison.
export const CLIP = `(() => { ${HELPERS}; const d = dlg(); if (!d) return null;
  const r = d.getBoundingClientRect(), x = Math.max(0, r.x), y = Math.max(0, r.y);
  return [x, y, Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y];
})()`;

const OPENED = `(() => { ${HELPERS}; return !!SEARCH() || !!dlg(); })()`;
const SETTINGS_BUTTON = `(() => { ${DEEP_DOM}
  for (const e of deepElements('button,[role="button"]')) {
    if (!/^settings$/i.test((e.getAttribute('aria-label') || '').trim())) continue;
    const p = deepPoint(e); if (p) return p;
  }
  return null;
})()`;
const NAV_HELPERS = `
const rows = e => [...deepElements('button,[role="button"],[role="tab"],a', e)].filter(vis);
const label = e => norm(e.getAttribute('aria-label') || e.innerText).toLowerCase();
const navRoot = () => {
  // Search and the page links share a column; the content pane is its sibling.
  const d = dlg();
  for (let e = SEARCH()?.parentElement; e && e !== document.body; e = deepParent(e)) {
    const names = rows(e).map(label);
    if (['general', 'appearance', 'chat'].filter(name => names.some(n => n === name || n.startsWith(name + ' '))).length >= 2) return e;
    if (e === d) break;
  }
  return null;
};
const navItem = name => {
  const nav = navRoot();
  if (!nav) return null;
  const options = rows(nav), wanted = norm(name).toLowerCase();
  return options.find(e => label(e) === wanted) ?? options.find(e => label(e).startsWith(wanted + ' ')) ?? null;
};
const navSelected = e => !!e && (e.getAttribute('aria-current') === 'page' || e.getAttribute('aria-selected') === 'true' || /(?:oc-selected|bg-interactive-selection)/.test(String(e.className)));
const pageMarker = name => {
  const nav = navRoot();
  return all(name).some(e => vis(e) && !nav?.contains(e) && !e.contains(nav));
};
`;


export function settingsPageCheck(labels) {
  return `(() => { ${HELPERS}; ${NAV_HELPERS}; return !!dlg() && ${JSON.stringify(labels)}.every(pageMarker); })()`;
}

export const CONTENT_CLIP = `(() => { ${HELPERS}; ${NAV_HELPERS};
  const d = dlg(); if (!d) return null;
  const r = d.getBoundingClientRect(), nav = navRoot();
  const left = innerWidth > 700 && nav ? nav.getBoundingClientRect().right : r.left;
  const x = Math.max(0, left), y = Math.max(0, r.top);
  return [x, y, Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y];
})()`;

const ex = (page, body) => page.eval(`(() => { ${HELPERS}; ${NAV_HELPERS}; ${body} })()`);

const key = (page, k, code, vk, modifiers) => page('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers })
  .then(() => page('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers }));

export async function openSettings(page) {
  await page.waitFor(`document.body && document.body.innerText.length > 80`, 40000);
  if (await page.eval(OPENED)) return;
  await page.click(await page.eval('Math.round(innerWidth * 0.55)'), 6);
  for (let attempt = 0; attempt < 4; attempt++) {
    if (await page.eval(OPENED)) return;
    if (await page.eval('innerWidth <= 700')) {
      await openSidebar(page).catch(() => null);
    }
    const g = await page.waitFor(SETTINGS_BUTTON, 3000).catch(() => null);
    if (g) {
      await page.click(g.x, g.y);
      if (await page.waitFor(OPENED, 2200).catch(() => false)) return;
    }
    // Keyboard fallback for desktop when the sidebar is collapsed.
    await key(page, ',', 'Comma', 188, 2);
    if (await page.waitFor(OPENED, 1800).catch(() => false)) return;
  }
  if (!(await page.eval(OPENED))) throw Error('settings window did not open');
  await page.sleep(700);
}

// A page counts as reached when its nav item reads as selected, or when the page's own labels show:
// NSH marks selection with accessibilityState, so the labels are the check that holds on both sides.
export async function navTo(page, nav, assert = []) {
  const name = JSON.stringify(nav), markers = JSON.stringify(assert);
  const check = `const item = navItem(${name}); return navSelected(item) || (!navRoot() && ${markers}.length > 0 && ${markers}.every(pageMarker));`;
  for (let i = 0; i < 5; i++) {
    if (await ex(page, check)) return;
    const p = await ex(page, `
      const item = navItem(${name});
      if (!item) {
        const nav = navRoot();
        const scroller = nav && [...nav.querySelectorAll('*')].find(e => e.clientHeight > 150 && e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY));
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
        return null;
      }
      item.scrollIntoView({ block: 'center' });
      const r = item.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    `);
    if (p) {
      await page.move(p.x, p.y);
      await page.sleep(100);
      await page.click(p.x, p.y);
    }
    await page.sleep(650);
    if (p && assert.length && await ex(page, `return ${markers}.every(pageMarker);`)) return;
  }
  if (!(await ex(page, check))) throw Error('settings nav did not reach ' + nav);
}

export async function scrollToBottom(page) {
  await ex(page, 'return scrollBottom();');
  await page.sleep(500);
}

// A checkbox row: role=button carrying aria-pressed, labelled by its own text or aria-label.
export async function setToggle(page, name, want) {
  for (let i = 0; i < 5; i++) {
    const on = await ex(page, `return pressed(${JSON.stringify(name)}) === null ? null : (pressed(${JSON.stringify(name)}) === 'true' || pressed(${JSON.stringify(name)}) === 'on' || pressed(${JSON.stringify(name)}) === 'checked');`);
    if (on === want) return;
    const p = await ex(page, `return point(${JSON.stringify(name)});`);
    if (!p) { await page.sleep(500); continue; }
    await page.click(p.x, p.y);
    await page.sleep(900);
  }
  throw Error('toggle ' + name + ' did not reach ' + want);
}

export async function clickNamed(page, name, times = 1) {
  for (let i = 0; i < times; i++) {
    const p = await ex(page, `return point(${JSON.stringify(name)});`);
    if (!p) throw Error('no target for ' + JSON.stringify(name));
    await page.click(p.x, p.y);
    await page.sleep(1100);
  }
}

export async function assertAll(page, assert) {
  const ok = await page.waitFor(`(() => { ${HELPERS}; return ${JSON.stringify(assert)}.every(present); })()`, 15000).catch(() => false);
  if (!ok) throw Error('settings state did not show: ' + JSON.stringify(assert));
}

// One state module per inventory cell. `reach` is a list of names to click, or an async function.
export function settingsState({ nav, assert = [], reach = [], clip = CLIP, settleMs = 500 }) {
  return {
    url: SESSION_URL,
    clipJs: clip,
    settleMs,
    async inState(page) {
      return !!(await page.eval(`(() => { ${HELPERS}; return !!dlg() && ${JSON.stringify(assert)}.every(present); })()`).catch(() => false));
    },
    async setup(page) {
      await openSettings(page);
      await navTo(page, nav, assert);
      if (!Array.isArray(reach)) {
        await reach(page);
      } else if (reach.length) {
        for (let attempt = 0; attempt < 3; attempt++) {
          const done = await ex(page, `return ${JSON.stringify(assert)}.every(present);`).catch(() => false);
          if (done) break;
          for (const n of reach) {
            const p = await ex(page, `return point(${JSON.stringify(n)});`).catch(() => null);
            if (p) { await page.click(p.x, p.y); await page.sleep(1100); }
          }
        }
      }
      await assertAll(page, assert);
      await page.sleep(500);
    },
  };
}

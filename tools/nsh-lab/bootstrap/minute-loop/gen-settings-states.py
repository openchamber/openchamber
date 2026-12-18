#!/usr/bin/env python3
"""Generate states/<screen>.mjs for the settings zone from the reach recordings."""
import json, sys
sys.dont_write_bytecode = True
from output import write

with open(sys.argv[1]) as stream:
    recs = json.load(stream)
byk = {}
for r in recs:
    byk[r["state_key"]] = r

TEMPLATE = r'''// Synthetic settings probe.
const NAV = {nav_js};
const EXTRA = {extra_js};
const ASSERT = {assert_js};

const HELPER = `
const norm = s => (s || '').replace(/\s+/g, ' ').trim();
const vis = e => { if (!e) return false; const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05; };
const dlg = () => document.querySelector('[role="dialog"]');
const CLICKABLE = 'button,[role="button"],[role="tab"],a,input,select,textarea,[role="checkbox"],[role="switch"],[role="menuitem"]';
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
const point = t => { const l = all(t).filter(vis); const e = l.find(x => x.matches(CLICKABLE)) || l[0]; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; };
`;

const SETTINGS_BUTTON = `(() => { const e = [...document.querySelectorAll('button,[role="button"]')].find(e => /^settings$/i.test((e.getAttribute('aria-label') || '').trim())); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`;
const DIALOG = `(() => !!document.querySelector('[role="dialog"]'))()`;
const NAV_CURRENT = `(() => { const d = dlg(); if (!d) return false; const w = ${JSON.stringify(NAV)}; return [...d.querySelectorAll('button,[role="button"],[role="tab"],a')].some(e => { const t = (e.innerText || '').trim(); return (t === w || t.startsWith(w)) && e.getAttribute('aria-current'); }); })()`;

// The settings surface only: the dialog's own box, a few px wide of it.
const clipJs = `(() => { const d = document.querySelector('[role="dialog"]'); if (!d) return null; const r = d.getBoundingClientRect(); const x = Math.max(0, r.x - 6), y = Math.max(0, r.y - 6); return [x, y, Math.min(innerWidth, r.right + 6) - x, Math.min(innerHeight, r.bottom + 6) - y]; })()`;

export default {
  url: '/',
  clipJs,
  settleMs: 500,
  async inState(page) {
    return !!(await page.eval(`(() => { ${HELPER}; return !!dlg() && ${NAV_CURRENT} && ${JSON.stringify(ASSERT)}.every(present); })()`));
  },
  async setup(page) {
    const ex = body => page.eval(`(() => { ${HELPER}; ${body} })()`);
    let lastMissing = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!(await page.eval(DIALOG))) {
        const g = await page.waitFor(SETTINGS_BUTTON, 40000).catch(() => null);
        if (g) { await page.click(g.x, g.y); await page.sleep(1500); }
      }
      if (!(await page.eval(DIALOG))) {
        for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers: 2 });
        await page.sleep(1800);
      }
      if (!(await page.eval(DIALOG))) continue;
      // The nav item: keep clicking until it reads as current (an opening dialog can swallow one click).
      for (let i = 0; i < 8 && !(await ex(`return ${NAV_CURRENT}`)); i++) {
        const p = await ex(`return point(${JSON.stringify(NAV)});`);
        if (p) await page.click(p.x, p.y);
        await page.sleep(900);
      }
      if (!(await ex(`return ${NAV_CURRENT}`))) continue;
      // Sub-state: the recorded clicks inside the page, skipped when the state already shows.
      const done = await ex(`return ${JSON.stringify(ASSERT)}.every(present);`);
      if (!done) {
        for (const name of EXTRA) {
          const p = await ex(`return point(${JSON.stringify(name)});`);
          if (!p) throw Error('settings/' + NAV + ': no target for ' + JSON.stringify(name));
          await page.click(p.x, p.y);
          await page.sleep(1100);
        }
      }
      const ok = await page.waitFor(`(() => { ${HELPER}; return ${JSON.stringify(ASSERT)}.every(present); })()`, 12000).catch(() => false);
      if (ok) { await page.sleep(400); return; }
      lastMissing = await ex(`return ${JSON.stringify(ASSERT)}.filter(t => !present(t));`).catch(() => 'eval-failed');
    }
    const text = await ex(`return dlg() ? norm(dlg().innerText).slice(0, 300) : 'no dialog'`).catch(() => 'no dialog');
    throw Error('settings/' + NAV + ' did not reach the state; missing ' + JSON.stringify(lastMissing) + '; page ' + JSON.stringify(text));
  },
};
'''


def main(keys):
    for key in keys:
        r = byk.get(key)
        if not r:
            sys.exit("No recording for the requested key")
        rec = r["recording"]["react"]
        clicks = [(s.get("target") or {}).get("name") for s in rec.get("steps", []) if s.get("op") == "click"]
        asserts = [(a.get("target") or {}).get("name") for a in rec.get("assert", [])]
        nav, extra = clicks[0], [c for c in clicks[1:] if c]
        name = key.replace(".", "-")
        src = (TEMPLATE.replace("{nav_js}", json.dumps(nav)).replace("{extra_js}", json.dumps(extra))
               .replace("{assert_js}", json.dumps(asserts)))
        write(name, src)
        print("wrote", name, "nav=", nav, "extra=", extra)


if __name__ == "__main__":
    main(sys.argv[2:])

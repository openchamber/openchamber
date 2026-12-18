import sys, json
sys.dont_write_bytecode = True
from output import write

TPL = """// Recon {nav}: open the page and fail with the visible controls, so a cell state can name them.
import {{ settingsState, openSettings, navTo, HELPERS, CLIP, SESSION_URL }} from './_seta.mjs';

const dump = async page => page.eval(`(() => {{ ${{HELPERS}}; const d = dlg(); if (!d) return 'no-surface';
  return [...d.querySelectorAll('button,[role="button"],[role="tab"],[role="menuitem"],[role="combobox"],select,input,a')]
    .filter(vis).map(e => {{ const r = e.getBoundingClientRect();
      return ((e.getAttribute('role') || e.tagName.toLowerCase()) + '|' + norm(e.getAttribute('aria-label') || e.innerText || '')).slice(0, 70) + '@' + Math.round(r.x) + ',' + Math.round(r.y); }}).join(' ; '); }})()`);

export default {{
  url: SESSION_URL,
  clipJs: CLIP,
  async setup(page) {{
    await openSettings(page);
    await navTo(page, {nav}, []);
    throw Error('RECON ' + await dump(page));
  }},
}};
"""

for name, nav in json.loads(sys.argv[1]).items():
    write(name, TPL.format(nav=json.dumps(nav)))
    print("recon", name, nav)

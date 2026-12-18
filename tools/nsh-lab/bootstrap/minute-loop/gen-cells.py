#!/usr/bin/env python3
"""Claimed settings cells -> thin state modules over _seta.mjs."""
import json, sys
sys.dont_write_bytecode = True
from output import write

# cell -> (nav, assert override or None, extra reach clicks beyond the recording)
PLAN = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}

for cell, spec in PLAN.items():
    nav = spec["nav"]
    reach = spec.get("reach", [])
    assert_ = spec["assert"]
    name = cell.replace(".", "-")
    src = f"""// Settings probe.
import {{ settingsState }} from './_seta.mjs';

export default settingsState({{
  nav: {json.dumps(nav)},
  assert: {json.dumps(assert_)},
  reach: {json.dumps(reach)},
}});
"""
    write(name, src)
    print("wrote", name, nav, reach, assert_)

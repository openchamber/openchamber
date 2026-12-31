import { readFileSync } from 'node:fs';

// Check what the linked server actually calls. A DLL with new exports can
// still sit beside a server linked against the Windows fallback functions.
export function checkWindowsTransport(report) {
  const symbols = new Set();
  for (const [block] of report.matchAll(/^Import \{\r?\n[\s\S]*?^\}/gm)) {
    if (!/^  Name: ocgittransport\.dll\r?$/im.test(block)) continue;
    for (const [, name] of block.matchAll(/^  Symbol: (\w+) \(\d+\)\r?$/gm)) symbols.add(name);
  }
  const required = {
    'session moves': ['ocpush_move_reserve', 'ocpush_move_drop', 'ocpush_move_writer', 'ocpush_move_leave'],
    'skill repositories': ['oc_rpc_open_skill'],
    'model catalog downloads': ['ocfetch_models', 'ocfetch_models_state', 'ocfetch_models_read', 'ocfetch_models_stop'],
  };
  const missing = Object.entries(required)
    .filter(([, names]) => names.some(name => !symbols.has(name)))
    .map(([feature]) => feature);
  if (missing.length) throw new Error(`Windows server lacks native transport imports for ${missing.join(', ')}`);
}

if (import.meta.main) checkWindowsTransport(readFileSync(process.argv[2], 'utf8'));

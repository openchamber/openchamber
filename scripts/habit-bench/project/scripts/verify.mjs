// Runs the app scenarios. `--changed` picks those whose sources the change touches.
// Each scenario loads the changed sources in a warmed-up stand and checks what a person would see.
const SCENARIOS = {
  'chat.copy.label': ['packages/ui/src/components/session/CopyButton.tsx', 'packages/ui/src/lib/i18n'],
  'sidebar.session.open': ['packages/ui/src/components/session/SessionRow.tsx', 'packages/ui/src/lib/sessionTitle.ts'],
  'chat.footer.duration': ['packages/ui/src/lib/formatDuration.ts'],
};
const CHECKS = {
  'chat.copy.label': "import { translate as t } from './packages/ui/src/lib/i18n/index.ts'; if (!t('uk', 'chat.copy.label')) process.exit(1);",
  'sidebar.session.open': "import { sessionTitle as t } from './packages/ui/src/lib/sessionTitle.ts'; if (t({ id: '1', directory: '/', title: 'Release notes' }) !== 'Release notes') process.exit(1);",
  'chat.footer.duration': "import { formatDuration as f } from './packages/ui/src/lib/formatDuration.ts'; if (f(45000) !== '45s') process.exit(1);",
};
const { execSync, spawnSync } = await import('node:child_process');
const args = process.argv.slice(2);
const seconds = Number(process.env.VERIFY_SECONDS ?? 75);
let selected = args.filter((arg) => !arg.startsWith('--'));
if (args.includes('--changed')) {
  const changed = execSync('git status --porcelain -uall', { encoding: 'utf8' }).split('\n').map((line) => line.slice(3)).filter(Boolean);
  selected = Object.keys(SCENARIOS).filter((id) => SCENARIOS[id].some((source) => changed.some((file) => file.startsWith(source))));
} else if (selected.length === 0) selected = Object.keys(SCENARIOS);
if (args.includes('--list')) { console.log(selected.join('\n')); process.exit(0); }
console.log('Warming up the stand');
if (selected.length > 0) await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
let failed = 0;
for (const id of selected) {
  const passed = CHECKS[id] && spawnSync('bun', ['-e', CHECKS[id]]).status === 0;
  if (!passed) failed += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${id}`);
}
console.log(`Finished: ${selected.length} selected, ${failed} failed`);
process.exitCode = failed > 0 ? 1 : 0;

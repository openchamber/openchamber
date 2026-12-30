import { expect, it } from 'vitest';
import { deriveTitle, namePool, taskTitle } from './titles.js';

it.each([
  ['Localize and resolve server.main worker_violation at', 'integration boundaries', 'Localize and resolve server.main worker_violation'],
  ['Build VM1 OC_BLOOD_SLOT=profile and verify final changes in', 'production', 'Build VM1 OC_BLOOD_SLOT=profile and verify final changes'],
  ['Finish PR wait handoff in card_wait/card_pull/card_grant and', 'focused tests', 'Finish PR wait handoff in card_wait/card_pull/card_grant'],
  ['Wire existing local_pull_pass in server/main.blood via', 'independent fork', 'Wire existing local_pull_pass in server/main.blood'],
  ['Resolve remaining route_id 1981 collision in', 'server/generated_route_index.blood', 'Resolve remaining route_id 1981 collision'],
  ['Перевір та виправ індекс дочірніх сесій між проєктами через', 'окреме вікно', 'Перевір та виправ індекс дочірніх сесій між проєктами'],
])('repairs a derived title on creation and read: %s', (title, rest, expected) => {
  const task = { key: 'proof', brief: `${title} ${rest}`, title };
  expect(deriveTitle(task.brief)).toBe(expected);
  expect(namePool({ goal: 'Release', tasks: [task] }).tasks[0].title).toBe(expected);
  expect(taskTitle({ ...task, title: 'Turn notifications on' })).toBe('Turn notifications on');
});

it('keeps whole clauses and removes dangling separators, brackets and chains of function words', () => {
  expect(deriveTitle('Check Node.js support, then verify the installation')).toBe('Check Node.js support');
  expect(deriveTitle('Check the installer and the (')).toBe('Check the installer');
  expect(deriveTitle('Перевірити зміни та в /')).toBe('Перевірити зміни');
  expect(deriveTitle('Verify src/tools/')).toBe('Verify src/tools');
});

it.each(['Sign in', 'Log in', 'Turn notifications on', 'Verify src/tools/', 'Verify src/tools\\', 'Verify src/tools ('])('preserves authored title %s', title => {
  for (const rest of ['', ' to the application with your existing account', ' and verify the final release on every available platform before publishing']) {
    expect(taskTitle({ key: 'test', title, brief: title + rest })).toBe(title);
  }
});

it('keeps the first sixty code points of a brief without spaces', () => {
  const brief = '检查应用'.repeat(17);
  expect(deriveTitle(brief)).toBe('检查应用'.repeat(15));
  expect(taskTitle({ key: 'test', brief })).toBe(deriveTitle(brief));
  expect(deriveTitle('𠀀'.repeat(68))).toBe('𠀀'.repeat(60));
});

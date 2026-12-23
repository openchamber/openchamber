import { expect, it } from 'vitest';
import { deviceIcon, seedMachineIcon } from './machine-icon.js';
import { sanitizeMachineSettings } from '../settings/settings-machines.js';

it.each([
  ['MacBookPro18,1', '', 'laptop'], ['Macmini9,1', '', 'mini'], ['iMac20,1', '', 'monitor'],
  ['Raspberry Pi 4 Model B', '3', 'raspberry-pi'], ['Amazon EC2', '3', 'cloud'],
  ['Virtual Machine', '3', 'server'], ['PC', '10', 'laptop'], ['PC', '7', 'tower'], ['', '', 'server'],
])('recognizes %s with chassis %s', (model, chassis, icon) => {
  expect(deviceIcon(model, chassis)).toBe(icon);
});

it('keeps a choice made during detection and retains it on subsequent starts', async () => {
  let settings = {};
  const save = async resolve => { settings = { ...settings, ...sanitizeMachineSettings(resolve(settings)) }; };
  await seedMachineIcon(save, async () => {
    settings = { nodeIcon: 'docker' };
    return 'laptop';
  });
  await seedMachineIcon(save, async () => 'tower');
  expect(settings.nodeIcon).toBe('docker');
  settings = {};
  await seedMachineIcon(save, async () => { throw new Error('unavailable'); });
  expect(settings.nodeIcon).toBe('server');
  expect(sanitizeMachineSettings({ nodeIcon: 'auto' })).not.toHaveProperty('nodeIcon');
});

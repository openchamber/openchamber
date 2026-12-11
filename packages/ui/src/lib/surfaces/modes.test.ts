import { expect, test } from 'bun:test';

import { isPluginContextPanelMode, machinePluginMode, machinePluginOf, pluginModeFromId } from './modes';

const NODE = 'a1b2c3d4e5f6';

test('the same extension id on two computers makes two panels', () => {
  const there = machinePluginMode(NODE, 'print-queue');
  expect(there).not.toBe(pluginModeFromId('print-queue'));
  expect(machinePluginMode('ffffffffffff', 'print-queue')).not.toBe(there);
  expect(isPluginContextPanelMode(there)).toBe(true);
  expect(machinePluginOf(there)).toEqual({ nodeId: NODE, guestId: 'print-queue' });
  expect(machinePluginOf(pluginModeFromId('print-queue'))).toBeNull();
});

test('only a machine id and an extension id make a machine panel', () => {
  for (const mode of ['plugin:node:x:print-queue', `plugin:node:${NODE}:`, `plugin:node:${NODE}:a:b`, 'plugin:node', `plugin:node:${NODE}`]) {
    expect([mode, machinePluginOf(mode)]).toEqual([mode, null]);
  }
});

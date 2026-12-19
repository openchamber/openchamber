import type { GhosttyTerminalCore } from './core';

export function sendTerminalKeyTap(
  core: GhosttyTerminalCore,
  output: { onData: (data: string) => void },
  key: 'Backspace' | 'Enter',
): void {
  const event = new KeyboardEvent('keydown', { key, code: key });
  const data = core.encodeKey(event, navigator.platform)
    + core.encodeKey(event, navigator.platform, 'release');
  if (data.length > 0) output.onData(data);
}

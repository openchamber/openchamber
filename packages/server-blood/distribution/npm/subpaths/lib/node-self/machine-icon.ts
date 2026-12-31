import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { binding } from '../../native.js';
import type * as Icon from '../../../contracts/lib/node-self/machine-icon.js';

export const machineIcon = z.enum([
  'laptop', 'monitor', 'tower', 'mini', 'server', 'cloud', 'cpu', 'terminal', 'container', 'globe',
  'apple', 'windows', 'linux', 'raspberry-pi', 'docker',
]);
export type MachineIcon = z.infer<typeof machineIcon>;
export const deviceIcon = binding<typeof Icon.deviceIcon>('spaces.device');

async function run(command: string, args: string[]) {
  const { stdout } = await promisify(execFile)(command, args, { maxBuffer: 4096, timeout: 3000, windowsHide: true });
  return stdout.trim();
}
async function detectIcon(): Promise<MachineIcon> {
  if (process.platform === 'linux') {
    const fields = ['/proc/1/cgroup', '/proc/device-tree/model', '/sys/class/dmi/id/sys_vendor',
      '/sys/class/dmi/id/product_name', '/sys/class/dmi/id/chassis_type'];
    const [groups, board, vendor, model, chassis] = await Promise.all(fields.map(file =>
      readFile(file, 'utf8').then(text => text.trim(), () => '')));
    if (groups?.includes('docker') || await readFile('/.dockerenv').then(() => true, () => false)) return 'docker';
    return deviceIcon(`${board} ${vendor} ${model}`, chassis ?? '');
  }
  if (process.platform === 'darwin') {
    const hardware = await run('/usr/sbin/sysctl', ['-n', 'hw.model']);
    if (!/^Mac\d/.test(hardware)) return deviceIcon(hardware, '');
    const details = await run('/usr/sbin/system_profiler', ['SPHardwareDataType', '-json']);
    const schema = z.object({ SPHardwareDataType: z.array(z.object({ machine_name: z.string() })) });
    const name = schema.parse(JSON.parse(details)).SPHardwareDataType[0]?.machine_name ?? '';
    return deviceIcon(name.replaceAll(' ', ''), '');
  }
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const shell = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
    const command = '(Get-CimInstance Win32_ComputerSystem).Model; (Get-CimInstance Win32_SystemEnclosure).ChassisTypes | Select-Object -First 1';
    const output = await run(shell, ['-NoProfile', '-NonInteractive', '-Command', command]);
    const [model = '', chassis = ''] = output.split(/\r?\n/);
    return deviceIcon(model, chassis);
  }
  return 'server';
}
export const seedMachineIcon: typeof Icon.seedMachineIcon = async (save, detect = detectIcon) => {
  const icon = await detect().catch(() => 'server' as const);
  await save(settings => machineIcon.safeParse(settings.nodeIcon).success ? {} : { nodeIcon: icon });
};

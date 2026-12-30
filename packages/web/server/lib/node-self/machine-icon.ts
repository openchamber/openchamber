import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { SettingsDocument } from '../settings/settings-helpers.js';

export const machineIcon = z.enum([
  'laptop', 'monitor', 'tower', 'mini', 'server',
  'cloud', 'cpu', 'terminal', 'container', 'globe',
  'apple', 'windows', 'linux', 'raspberry-pi', 'docker',
]);
export type MachineIcon = z.infer<typeof machineIcon>;

export function deviceIcon(model: string, chassis: string): MachineIcon {
  if (/raspberry pi/i.test(model)) return 'raspberry-pi';
  if (/^MacBook/i.test(model)) return 'laptop';
  if (/^iMac/i.test(model)) return 'monitor';
  if (/^Mac(mini|studio)/i.test(model)) return 'mini';
  if (/^MacPro/i.test(model)) return 'tower';
  if (/amazon ec2|google compute engine|digitalocean|openstack/i.test(model)) return 'cloud';
  if (/virtual machine|vmware|virtualbox|qemu|kvm/i.test(model)) return 'server';
  switch (Number(chassis)) {
    case 8: case 9: case 10: case 14: case 31: case 32: return 'laptop';
    case 13: return 'monitor';
    case 35: case 36: return 'mini';
    case 3: case 4: case 5: case 6: case 7: return 'tower';
    default: return 'server';
  }
}

const read = (file: string) => readFile(file, 'utf8').then(value => value.trim()).catch(() => '');
const run = async (command: string, args: string[]) => (
  await promisify(execFile)(command, args, { timeout: 3000, windowsHide: true, maxBuffer: 4096 })
).stdout.trim();

async function detectIcon(): Promise<MachineIcon> {
  if (process.platform === 'darwin') {
    const model = await run('/usr/sbin/sysctl', ['-n', 'hw.model']);
    if (!/^Mac\d/.test(model)) return deviceIcon(model, '');
    const hardware = await run('/usr/sbin/system_profiler', ['SPHardwareDataType', '-json']);
    const info = z.object({ SPHardwareDataType: z.array(z.object({ machine_name: z.string() })) }).parse(JSON.parse(hardware));
    return deviceIcon(info.SPHardwareDataType[0]?.machine_name.replaceAll(' ', '') ?? '', '');
  }
  if (process.platform === 'linux') {
    const [docker, board, vendor, model, chassis] = await Promise.all([
      read('/proc/1/cgroup'), read('/proc/device-tree/model'), read('/sys/class/dmi/id/sys_vendor'),
      read('/sys/class/dmi/id/product_name'), read('/sys/class/dmi/id/chassis_type'),
    ]);
    if (docker.includes('docker') || await readFile('/.dockerenv').then(() => true, () => false)) return 'docker';
    return deviceIcon(`${board} ${vendor} ${model}`, chassis);
  }
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const result = await run(`${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, [
      '-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_ComputerSystem).Model; (Get-CimInstance Win32_SystemEnclosure).ChassisTypes | Select-Object -First 1',
    ]);
    const [model, chassis] = result.split(/\r?\n/);
    return deviceIcon(model ?? '', chassis ?? '');
  }
  return 'server';
}

export type SaveMachineIcon = (changes: (current: SettingsDocument) => SettingsDocument) => Promise<void>;

export async function seedMachineIcon(save: SaveMachineIcon, detect = detectIcon) {
  const icon = await detect().catch(() => 'server' as const);
  await save(current => machineIcon.safeParse(current.nodeIcon).success ? {} : { nodeIcon: icon });
}

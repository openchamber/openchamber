import { spawnSync } from 'node:child_process';

let cachedMacosMajorVersion = null;

export const macosMajorVersion = () => {
  if (process.platform !== 'darwin') return 0;
  if (cachedMacosMajorVersion !== null) return cachedMacosMajorVersion;
  const raw = typeof process.getSystemVersion === 'function'
    ? process.getSystemVersion()
    : (spawnSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout || '').trim();
  const [majorRaw, minorRaw] = raw.split('.');
  const major = Number.parseInt(majorRaw || '0', 10);
  const minor = Number.parseInt(minorRaw || '0', 10);
  cachedMacosMajorVersion = major === 10 ? minor : major;
  return cachedMacosMajorVersion;
};

let cachedMacTrafficLightPosition = null;

const macTrafficLightBasePosition = (major) => (major >= 26 ? { x: 14, y: 13 } : { x: 16, y: 17 });

export const macTrafficLightPosition = () => {
  if (!cachedMacTrafficLightPosition) {
    cachedMacTrafficLightPosition = Object.freeze(macTrafficLightBasePosition(macosMajorVersion()));
  }
  return cachedMacTrafficLightPosition;
};

export const macTrafficLightPositionForHeader = (headerHeight, major = macosMajorVersion()) => {
  const base = macTrafficLightBasePosition(major);
  const baseHeaderHeight = major > 0 && major <= 15 ? 56 : 40;
  const extraHeight = Number.isFinite(headerHeight) ? Math.max(0, headerHeight - baseHeaderHeight) : 0;
  return Object.freeze({ x: base.x, y: Math.round(base.y + extraHeight / 2) });
};

import { describe, expect, it } from 'vitest';

import { PROCESS_TITLES, titledExecutable } from './process-title.js';

describe('the executable a long-lived process starts from', () => {
  const app = 'C:\\Users\\me\\AppData\\Local\\Programs\\OpenChamber\\OpenChamber.exe';

  it('is the named copy the Windows installer links next to the app, so Task Manager shows the name', () => {
    const seen = [];
    const exists = (file) => { seen.push(file); return true; };
    expect(titledExecutable(PROCESS_TITLES.openCode, app, 'win32', exists)).toBe('C:\\Users\\me\\AppData\\Local\\Programs\\OpenChamber\\OpenCode.exe');
    expect(titledExecutable(PROCESS_TITLES.server, app, 'win32', exists)).toBe('C:\\Users\\me\\AppData\\Local\\Programs\\OpenChamber\\OpenChamber Server.exe');
    expect(seen).toHaveLength(2);
  });

  it('falls back to the app itself where no named copy exists, and elsewhere than Windows', () => {
    expect(titledExecutable(PROCESS_TITLES.git, app, 'win32', () => false)).toBe(app);
    expect(titledExecutable(PROCESS_TITLES.git, '/opt/OpenChamber/openchamber', 'linux', () => true)).toBe('/opt/OpenChamber/openchamber');
  });
});

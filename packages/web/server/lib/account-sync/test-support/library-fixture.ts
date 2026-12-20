import fs from 'node:fs/promises';
import path from 'node:path';

export const themeFixture = (name: string, id = 'library-theme') => ({
  metadata: { id, name, variant: 'dark', description: '', version: '1.0.0', tags: [] },
  colors: {
    primary: { base: '#ffffff' },
    surface: { background: '#000000', foreground: '#ffffff', muted: '#111111', mutedForeground: '#eeeeee', elevated: '#222222' },
    interactive: { border: '#444444' },
    status: { error: '#ff0000', warning: '#ffaa00', success: '#00ff00', info: '#0000ff' },
    syntax: { base: { keyword: '#ff0000', string: '#00ff00', number: '#ffaa00', function: '#0000ff', variable: '#ffffff', type: '#555555', comment: '#666666', operator: '#777777' } },
  },
});

export const writeFixtureFile = async (file: string, data: string | Buffer) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
};

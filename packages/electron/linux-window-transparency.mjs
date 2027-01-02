import fs from 'node:fs';
import path from 'node:path';
import { colorAlpha } from '../ui/src/lib/theme/color.ts';

const hasTranslucentSurface = (file) => {
  try {
    const surface = JSON.parse(fs.readFileSync(file, 'utf8'))?.colors?.surface;
    return [surface?.background, surface?.muted, surface?.elevated].some((color) => {
      const alpha = colorAlpha(String(color ?? ''));
      return alpha !== null && alpha < 1;
    });
  } catch {
    return false;
  }
};

const hasTranslucentTheme = (themesDir) => {
  try {
    return fs.readdirSync(themesDir)
      .some((name) => name.toLowerCase().endsWith('.json') && hasTranslucentSurface(path.join(themesDir, name)));
  } catch {
    return false;
  }
};

export const shouldUseLinuxTransparency = ({ platform, frameless, themesDir }) => (
  platform === 'linux' && frameless && hasTranslucentTheme(themesDir)
);

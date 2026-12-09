import * as path from 'node:path';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tiff', '.ico']);

export const isImagePath = (filePath: unknown): boolean => (
  IMAGE_EXTENSIONS.has(path.extname(String(filePath ?? '')).toLowerCase())
);

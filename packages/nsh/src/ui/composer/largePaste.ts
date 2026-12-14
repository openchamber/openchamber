export const LARGE_PASTE_CHARS = 2000;
export const LARGE_PASTE_LINES = 25;

export function isLargePaste(text: string): boolean {
  if (text.length >= LARGE_PASTE_CHARS) return text.trim().length > 0;
  let lines = 1;
  let blank = true;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 10) lines += 1;
    else if (blank && code !== 32 && code !== 9 && code !== 13) blank = false;
  }
  return !blank && lines >= LARGE_PASTE_LINES;
}

/** How many leading characters two strings share: where a paste landed in an edited value. */
export function commonPrefix(a: string, b: string): number {
  const end = Math.min(a.length, b.length);
  let index = 0;
  while (index < end && a.charCodeAt(index) === b.charCodeAt(index)) index += 1;
  return index;
}

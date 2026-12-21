export const gitfileTarget = (contents: string): string | null => {
  if (!contents.startsWith('gitdir: ')) return null;
  const target = contents.slice('gitdir: '.length).replace(/[\r\n]+$/, '');
  return target || null;
};

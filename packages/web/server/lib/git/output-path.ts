export const normalizeGitOutputPath = (value: string, platform = process.platform) => {
  if (platform !== 'win32') return value;
  return value.replace(/^\/([a-z])(?:\/|$)/i, (_: string, drive: string) => `${drive.toUpperCase()}:/`);
};

const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const readUtf8Names = (output: Buffer) => output.toString('latin1').split('\0').filter(Boolean).flatMap((name) => {
  try {
    return [strictUtf8.decode(Buffer.from(name, 'latin1'))];
  } catch {
    return [];
  }
});

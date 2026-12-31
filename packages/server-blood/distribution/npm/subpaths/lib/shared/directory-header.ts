export function decodeDirectoryHeader(header: string, encoding: string | string[] | undefined) {
  if (encoding !== 'uri' && !/%[\da-f]{2}/i.test(header)) return header;
  try {
    return decodeURIComponent(header);
  } catch {
    return header;
  }
}

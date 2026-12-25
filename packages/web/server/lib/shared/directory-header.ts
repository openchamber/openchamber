const PERCENT_ESCAPE = /%[0-9a-fA-F]{2}/;

export const decodeDirectoryHeader = (header: string, encoding: string | string[] | undefined) => {
  if (encoding !== 'uri' && !PERCENT_ESCAPE.test(header)) return header;
  try {
    return decodeURIComponent(header);
  } catch {
    return header;
  }
};

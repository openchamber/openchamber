export function ownHostOnly(src: string | undefined): string[] {
  if (!src) return [];
  try {
    const url = new URL(src);
    return url.protocol === "http:" || url.protocol === "https:" ? [url.hostname] : [];
  } catch {
    return [];
  }
}

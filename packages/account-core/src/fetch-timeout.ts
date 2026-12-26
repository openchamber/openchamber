export type FetchLike = (input: string | URL, init: RequestInit) => Promise<Response>;

export const fetchText = async (fetchImpl: FetchLike, input: string | URL, init: RequestInit, timeoutMs: number): Promise<{ response: Response; text: string }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(input, { ...init, signal: controller.signal });
    return { response, text: await response.text().catch((error) => {
      // A connection lost inside a good answer is a network failure, not an unreadable answer.
      if (response.ok) throw error;
      return '';
    }) };
  } finally {
    clearTimeout(timer);
  }
};

export const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

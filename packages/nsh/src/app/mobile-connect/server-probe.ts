import { z } from "zod";

const sessionStatus = z.object({ authenticated: z.boolean() });

export async function timedFetch(url: string, init?: RequestInit): Promise<Response | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetch(url, init),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 5000);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function probeMobileServer(url: string, token?: string): Promise<"valid" | "needs-login" | "unreachable"> {
  const session = await timedFetch(`${url}/auth/session`, token ? { headers: { authorization: `Bearer ${token}` } } : undefined);
  if (!session) return "unreachable";
  if (session.status === 401) return "needs-login";
  if (!session.ok) return "unreachable";
  const status = sessionStatus.safeParse(await session.json().catch(() => null));
  if (!status.success) return "unreachable";
  return status.data.authenticated ? "valid" : "needs-login";
}

type Principal = { account: string; device: string };
type Answer = { deviceId: string; answer: string; signature: string };
type Upload = {
  shareId: string; recipientAccountId: string; kind: string; wantsAnswer: boolean;
  expiresAt: number; document: string; wraps: Record<string, string>;
  manifest: { deviceId: string; context: string; digest: string; signature: string };
};
type Share = Upload & {
  fromAccountId: string; createdAt: number; status: 'open' | 'answered' | 'expired' | 'cancelled';
  answer?: Answer; answeredAt?: number;
};
const json = Response.json;
const missing = () => json({ error: 'missing' }, { status: 404 });
const denied = () => json({ error: 'unauthorized' }, { status: 401 });
const state = ({ shareId, status, answer, answeredAt }: Share) => ({ shareId, status, answer, answeredAt });

export function pagesRelay(authorize: (req: Request) => Principal | 'forbidden' | undefined, canReceive: (account: string) => boolean) {
  const shares = new Map<string, Share>();
  const calls: string[] = [];
  async function fetch(req: Request) {
    const { pathname } = new URL(req.url);
    const body = req.method === 'POST' ? await req.json() : null;
    const who = authorize(req);
    if (!who) return denied();
    if (who === 'forbidden') return json({ error: 'forbidden' }, { status: 403 });
    const { account, device } = who;
    const now = Date.now();
    for (const share of shares.values()) {
      if (share.status === 'open' && share.expiresAt <= now) share.status = 'expired';
    }
    if (pathname === '/a' && req.method === 'POST') {
      const upload: Upload = body;
      if (!canReceive(upload.recipientAccountId)) return json({ error: 'forbidden' }, { status: 403 });
      if (upload.manifest.deviceId !== device || !upload.document || !upload.wraps || upload.expiresAt <= now) return denied();
      const { shareId, expiresAt } = upload;
      if (shares.has(shareId)) return json({ error: 'share_exists' }, { status: 409 });
      shares.set(shareId, { ...upload, fromAccountId: account, createdAt: now, status: 'open', answer: undefined });
      calls.push(`${account}:post`);
      return json({ shareId, expiresAt });
    }
    if (pathname === '/a/inbox' && req.method === 'GET') {
      calls.push(`${account}:inbox`);
      return json({ shares: [...shares.values()]
        .filter(s => s.recipientAccountId === account && Object.hasOwn(s.wraps, device))
        .map(({ shareId, fromAccountId, kind, wantsAnswer, expiresAt, createdAt, status }) =>
          ({ shareId, fromAccountId, kind, wantsAnswer, expiresAt, createdAt, status })) });
    }
    if (pathname === '/a/states' && req.method === 'POST') {
      calls.push(`${account}:states`);
      return json({ states: body.ids.map((shareId: string) => {
        const s = shares.get(shareId);
        return s?.fromAccountId === account ? state(s) : { shareId, status: 'missing' };
      }) });
    }
    const match = /^\/a\/([\w-]+)(?:\/(answer|close))?$/.exec(pathname);
    if (!match) return missing();
    const [, id, op] = match;
    const s = shares.get(id);
    if (!s) return missing();
    if (op === 'close' && req.method === 'POST' && s.fromAccountId === account) {
      if (body.ifUnanswered && s.status === 'answered') return json({ error: 'answered', state: state(s) }, { status: 409 });
      if (s.status === 'open') s.status = 'cancelled';
      calls.push(`${account}:close`);
      return json(state(s));
    }
    if (s.recipientAccountId !== account || !Object.hasOwn(s.wraps, device)) return missing();
    if (!op && req.method === 'GET') {
      if (s.status !== 'open') return json({ status: s.status }, { status: 410 });
      const { wraps, ...share } = s;
      calls.push(`${account}:share`);
      return json({ ...share, wrap: wraps[device] });
    }
    if (op === 'answer' && req.method === 'POST' && s.wantsAnswer && body.deviceId === device && body.answer && body.signature) {
      if (s.status !== 'open') return json({ status: s.status }, { status: 409 });
      s.answer = body;
      s.answeredAt = now;
      s.status = 'answered';
      calls.push(`${account}:answer`);
      return json({ ok: true });
    }
    return missing();
  }
  return { fetch, calls };
}

import { sessionMoveOf } from '../opencode-trust/index.js';
import type { Request, Response, NextFunction } from '../shared/http-contracts.js';

const tails = new Map<string, Promise<void>>();

export async function holdSessionLocation(id: string) {
  const predecessor = tails.get(id) ?? Promise.resolve();
  let unlock!: () => void;
  const held = new Promise<void>(resolve => { unlock = resolve; });
  const tail = predecessor.then(() => held);
  tails.set(id, tail);
  await predecessor;
  return () => {
    unlock();
    if (tails.get(id) === tail) tails.delete(id);
  };
}

export async function withSessionLocation<T>(id: string, work: () => Promise<T>) {
  const release = await holdSessionLocation(id);
  try { return await work(); }
  finally { release(); }
}

export async function holdSessionLocationDuringMove(req: Request, res: Response, next: NextFunction) {
  const path = new URL(req.originalUrl || req.url, 'http://localhost').pathname;
  const id = sessionMoveOf(req.method || '', path);
  if (!id) return next();
  const release = await holdSessionLocation(id);
  res.once('finish', release);
  res.once('close', release);
  if (res.destroyed || res.writableEnded) return release();
  next();
}

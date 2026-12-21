import { sessionMoveOf } from '../opencode-trust/index.js';
import type { NextFunction, Request, Response } from '../shared/http-contracts.js';

const turns = new Map<string, Promise<void>>();

export const holdSessionLocation = async (sessionId: string) => {
  const previous = turns.get(sessionId) ?? Promise.resolve();
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const turn = previous.then(() => held);
  turns.set(sessionId, turn);
  await previous;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    release();
    if (turns.get(sessionId) === turn) turns.delete(sessionId);
  };
};

export const withSessionLocation = async <Result>(sessionId: string, work: () => Promise<Result>) => {
  const release = await holdSessionLocation(sessionId);
  try {
    return await work();
  } finally {
    release();
  }
};

export const holdSessionLocationDuringMove = async (req: Request, res: Response, next: NextFunction) => {
  const movedSessionID = sessionMoveOf(req.method || '', new URL(req.originalUrl || req.url, 'http://localhost').pathname);
  if (!movedSessionID) return next();
  const release = await holdSessionLocation(movedSessionID);
  res.once('finish', release);
  res.once('close', release);
  if (res.destroyed || res.writableEnded) return release();
  next();
};

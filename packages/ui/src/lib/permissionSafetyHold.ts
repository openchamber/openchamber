const HOLD_MESSAGE = /^Held by safety net(?: · ([a-z_]+))?$/;

export const safetyHoldOf = (message: string | null | undefined): { kind: string | null } | null => {
  const match = message ? HOLD_MESSAGE.exec(message) : null;
  return match ? { kind: match[1] ?? null } : null;
};

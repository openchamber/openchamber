import { createClientHandshake as create } from '@openchamber/ui/src/lib/relay/handshake.ts';

// A compact channel omits response headers only browsers ignore, such as
// Set-Cookie. Server clients read them and never ask for one.
export const createClientHandshake: typeof create = (key, options) => create(key, { ...options, compact: false });

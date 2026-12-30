import type { GuestHostSurface, GuestToolCall } from '@openchamber/sdk';

export type GuestToolFrameBinding = {
  entry: string;
  callKey: string;
  payload: GuestToolCall;
};

export const isInlineFrameSurface = (surface: GuestHostSurface): boolean => (
  surface === 'block' || surface === 'tool'
);

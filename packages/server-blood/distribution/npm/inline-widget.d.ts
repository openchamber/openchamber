import type { GuestTone, JsonValue, TrackerIdentifierKind } from '@openchamber/sdk';

type Action =
  | { service: { path: string; body?: JsonValue | undefined } }
  | { block: { name: string; args?: Record<string, string> | undefined } }
  | { url: string };

type Part =
  | { icon: string }
  | { text: string; tone?: GuestTone | undefined; mono?: boolean | undefined }
  | { badge: string; tone: GuestTone }
  | { button: { icon?: string | undefined; label?: string | undefined; title: string; action: Action } }
  | { progress: { value: number; max: number } };

export type GuestInlineWidgetContribution = {
  name: string;
  description: string;
  args: string[];
  triggers: { urls: { origin: string; identifier: TrackerIdentifierKind; item: string[] } };
  widget?: { tone?: GuestTone | undefined; parts: Part[]; action?: Action | undefined };
  content?: { path: string };
};

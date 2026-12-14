import { sessionMentionChip } from "@/lib/messages/sessionMentionChip";

export const sessionMentionChipButtonStates = [
  {
    id: "session-mention-chip-session",
    width: 360,
    direction: "ltr",
    chip: sessionMentionChip({ kind: "session", title: "Fix the relay cleanup" }),
    target: { sessionId: "ses_relay", messageId: null },
  },
  {
    id: "session-mention-chip-message",
    width: 360,
    direction: "ltr",
    chip: sessionMentionChip({ kind: "session-message", sessionTitle: "Release notes", excerpt: "Keep the old relay endpoint until every phone on 1.x has updated to 2.0" }),
    target: { sessionId: "ses_release", messageId: "msg_42" },
  },
  {
    id: "session-mention-chip-narrow",
    width: 120,
    direction: "ltr",
    chip: sessionMentionChip({ kind: "session", title: "A session title far too long for the narrow frame" }),
    target: { sessionId: "ses_narrow", messageId: null },
  },
  {
    id: "session-mention-chip-rtl",
    width: 360,
    direction: "rtl",
    chip: sessionMentionChip({ kind: "session", title: "تنظيف نقطة الترحيل" }),
    target: { sessionId: "ses_rtl", messageId: null },
  },
] as const;

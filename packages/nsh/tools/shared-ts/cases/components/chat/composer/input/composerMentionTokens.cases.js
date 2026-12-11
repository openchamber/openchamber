import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/input/composerMentionTokens";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

const session = (id, title, extra = {}) => ({ id, title, time: { created: 1, updated: 2 }, ...extra });

describe("composerMentionTokens", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the input source of inserted text", () => {
    expect(["", "plain", "@file.ts", "see @src/a.ts and more"].map((text) => m.getFileMentionInputSourceForInsertedText(text)));
  });
  test("inline skill mentions match known names exactly", () => {
    const skills = new Set(["review", "deploy", "Plan"]);
    expect([
      m.collectInlineSkillMentions("", skills),
      m.collectInlineSkillMentions("run $review then $deploy and $review again", skills),
      m.collectInlineSkillMentions("$plan $Plan $unknown", skills),
      m.collectInlineSkillMentions("price$review x ＄deploy ¥review", skills),
      m.collectInlineSkillMentions("$review:part.one", skills),
      m.collectInlineSkillMentions("$review", new Set()),
    ]);
  });
  test("session mentions wait for the sessions list", () => {
    expect([m.continuesSessionMention("deploy", null), m.continuesSessionMention("", null)]);
  });
  test("session mentions over loaded sessions", () => {
    const before = useGlobalSessionsStore.getState();
    const saved = { hasLoaded: before.hasLoaded, activeSessions: before.activeSessions, archivedSessions: before.archivedSessions };
    useGlobalSessionsStore.setState({
      hasLoaded: true,
      activeSessions: [session("s1", "Deploy pipeline"), session("s2", "Child work", { parentID: "s1" }), session("s3", "   ")],
      archivedSessions: [session("s4", "Archived release notes")],
    });
    try {
      expect([
        m.continuesSessionMention("deploy", null),
        m.continuesSessionMention("deploy", "s1"),
        m.continuesSessionMention("child", null),
        m.continuesSessionMention("release", null),
        m.continuesSessionMention("zzzz", null),
        m.continuesSessionMention("   ", null),
      ]);
    } finally {
      useGlobalSessionsStore.setState(saved);
    }
  });
});

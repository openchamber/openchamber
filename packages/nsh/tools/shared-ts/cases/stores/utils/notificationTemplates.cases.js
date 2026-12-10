import { describe, expect, test } from "bun:test";
import { EMPTY_NOTIFICATION_TEMPLATES, isLegacyDefaultTemplates } from "@/stores/utils/notificationTemplates";
const LEGACY = {
  completion: { title: "{agent_name} is ready", message: "{last_message}" },
  error: { title: "Tool error", message: "{last_message}" },
  question: { title: "{agent_name} needs input", message: "{last_message}" },
  subtask: { title: "Subtask complete", message: "{last_message}" }
};

describe("EMPTY_NOTIFICATION_TEMPLATES", () => {
  test("value", () => {
    expect(EMPTY_NOTIFICATION_TEMPLATES);
  });
});

describe("isLegacyDefaultTemplates", () => {
  test("exact legacy defaults", () => {
    expect(isLegacyDefaultTemplates(LEGACY));
  });
  test("legacy defaults plus newer keys", () => {
    expect(isLegacyDefaultTemplates({ ...LEGACY, workDone: { title: "x", message: "y" } }));
  });
  test("one title changed", () => {
    expect(isLegacyDefaultTemplates({ ...LEGACY, error: { title: "Error", message: "{last_message}" } }));
  });
  test("one message changed", () => {
    expect(isLegacyDefaultTemplates({ ...LEGACY, subtask: { title: "Subtask complete", message: "" } }));
  });
  test("one key missing", () => {
    const { question: _question, ...rest } = LEGACY;
    expect(isLegacyDefaultTemplates(rest));
  });
  test("empty templates", () => {
    expect(isLegacyDefaultTemplates(EMPTY_NOTIFICATION_TEMPLATES));
  });
  test("empty object", () => {
    expect(isLegacyDefaultTemplates({}));
  });
  test("null, undefined, string, number", () => {
    expect([isLegacyDefaultTemplates(null), isLegacyDefaultTemplates(undefined), isLegacyDefaultTemplates("x"), isLegacyDefaultTemplates(1)]);
  });
  test("array", () => {
    expect(isLegacyDefaultTemplates([LEGACY]));
  });
});

import { expect, test } from "nsh/test";
import { agentLabel, builtinAgentLabel } from "../../src/lib/agent-label";
import fixture from "./agent-label.react.fixture.json";

function translator(locale: string) {
  const catalogs: Record<string, Record<string, string>> = fixture.translations;
  return (key: string) => {
    const value = catalogs[locale]?.[key];
    if (value === undefined) throw new Error(`Missing fixture translation: ${locale} ${key}`);
    return value;
  };
}

for (const { locale, agent, expected } of fixture.agent) {
  test(`agent label for ${locale} ${JSON.stringify(agent)} preserves the selection`, () => {
    const original = { ...agent };
    expect(agentLabel(agent, translator(locale))).toBe(expected);
    expect(agent).toEqual(original);
  });
}

for (const { locale, name, expected } of fixture.builtin) {
  test(`built-in label for ${locale} ${name} matches React`, () => {
    expect(builtinAgentLabel(name, translator(locale))).toBe(expected ?? undefined);
  });
}

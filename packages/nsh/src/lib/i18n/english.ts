import { dictionaryOnUse } from "./dictionary";
import { formatTemplate } from "./format";
import { Texts } from "./texts";

const reactText = (key: string): string | null => {
  const text = Texts.text("en", key);
  return text === null ? null : formatTemplate(text);
};

export const dict = dictionaryOnUse(() => Texts.keys("en"), reactText);

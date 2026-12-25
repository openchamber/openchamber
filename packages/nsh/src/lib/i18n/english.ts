import { Catalogs } from "openchamber-native";

import { dictionaryOnUse } from "./dictionary";
import { formatTemplate } from "./format";

const reactText = (key: string): string | null => {
  const text = Catalogs.text("en", key);
  return text === null ? null : formatTemplate(text);
};

export const dict = dictionaryOnUse(() => Catalogs.keys("en"), reactText);

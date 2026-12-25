import type { Value, Values } from "../dom";
import { fieldsOf, isList } from "../guards";

const WEIGHTS = new Map<Value, number>([["normal", 400], ["bold", 700]]);

function range({ fontStyle, fontWeight, borderStyle, cursor, ...rest }: Values): Values {
  return {
    ...rest,
    fontWeight: WEIGHTS.get(fontWeight) ?? fontWeight,
    italic: fontStyle === "italic",
    dashed: borderStyle === "dashed",
    pointer: cursor === "pointer" && rest.key != null,
  };
}

export function decorationsOf(value: Value): Values[] {
  if (!isList(value)) return [];
  return value.map((item) => range(fieldsOf(item))).sort((a, b) => Number(a.start) - Number(b.start));
}

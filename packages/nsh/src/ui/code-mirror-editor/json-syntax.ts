const LINTED_EXTENSIONS = new Set(["json", "jsonc", "geojson"]);
export const MAX_LINTED_CHARS = 1_000_000;

export const isLintedJsonPath = (filePath: string): boolean => {
  const name = filePath.split("/").pop()?.toLowerCase() ?? "";
  const dot = name.lastIndexOf(".");
  return dot >= 0 && LINTED_EXTENSIONS.has(name.slice(dot + 1));
};

class SyntaxAt {
  constructor(readonly at: number) {}
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/**
 * Where the first syntax error of a JSON document is, or null. Comments and trailing commas
 * are allowed, as React reads the text after strip-json-comments with trailing commas.
 */
export function findJsonSyntaxError(text: string): number | null {
  if (text.trim() === "") return null;
  let i = 0;
  const fail = (at = i): never => {
    throw new SyntaxAt(at);
  };
  const space = () => {
    for (;;) {
      const c = text[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") i += 1;
      else if (c === "/" && text[i + 1] === "/") {
        const end = text.indexOf("\n", i);
        i = end < 0 ? text.length : end;
      } else if (c === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        if (end < 0) fail();
        i = end + 2;
      } else return;
    }
  };
  const string = () => {
    i += 1;
    for (;;) {
      if (i >= text.length) fail();
      const c = text.charCodeAt(i);
      if (c === 34) {
        i += 1;
        return;
      }
      if (c < 0x20) fail();
      if (c === 92) {
        const e = text[i + 1];
        if (e === "u") {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail(i);
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else fail(i);
      } else i += 1;
    }
  };
  const value = (): void => {
    space();
    const c = text[i];
    if (c === "{") {
      i += 1;
      space();
      if (text[i] === "}") {
        i += 1;
        return;
      }
      for (;;) {
        if (text[i] !== '"') fail();
        string();
        space();
        if (text[i] !== ":") fail();
        i += 1;
        value();
        space();
        if (text[i] === ",") {
          i += 1;
          space();
          if (text[i] === "}") break;
        } else if (text[i] === "}") break;
        else fail();
      }
      i += 1;
    } else if (c === "[") {
      i += 1;
      space();
      if (text[i] === "]") {
        i += 1;
        return;
      }
      for (;;) {
        value();
        space();
        if (text[i] === ",") {
          i += 1;
          space();
          if (text[i] === "]") break;
        } else if (text[i] === "]") break;
        else fail();
      }
      i += 1;
    } else if (c === '"') string();
    else if (c === "-" || (c !== undefined && c >= "0" && c <= "9")) {
      NUMBER.lastIndex = i;
      if (!NUMBER.exec(text)) fail();
      i = NUMBER.lastIndex;
    } else {
      const word = ["true", "false", "null"].find((literal) => text.startsWith(literal, i));
      if (!word) fail();
      i += word!.length;
    }
  };
  try {
    value();
    space();
    return i < text.length ? i : null;
  } catch (error) {
    if (error instanceof SyntaxAt) return Math.min(error.at, text.length);
    throw error;
  }
}

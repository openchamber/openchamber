export type StripJsonCommentsOptions = {
  trailingCommas?: boolean;
};

function blank(text: string): string {
  return text.replace(/[^\r\n]/g, " ");
}

export function stripJsonComments(source: string, options: StripJsonCommentsOptions = {}): string {
  let output = "";
  let index = 0;
  let inString = false;
  let pendingComma = -1;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (inString) {
      output += char;
      if (char === "\\" && index + 1 < source.length) {
        output += next;
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }

    if (char === "/" && next === "/") {
      let end = index + 2;
      while (end < source.length && source[end] !== "\n" && source[end] !== "\r") end += 1;
      output += blank(source.slice(index, end));
      index = end;
      continue;
    }

    if (char === "/" && next === "*") {
      const close = source.indexOf("*/", index + 2);
      const end = close === -1 ? source.length : close + 2;
      output += blank(source.slice(index, end));
      index = end;
      continue;
    }

    if (options.trailingCommas) {
      if (char === "}" || char === "]") {
        if (pendingComma >= 0) {
          output = `${output.slice(0, pendingComma)} ${output.slice(pendingComma + 1)}`;
        }
        pendingComma = -1;
      } else if (char === ",") {
        pendingComma = output.length;
      } else if (!/\s/.test(char)) {
        pendingComma = -1;
      }
    }

    if (char === '"') {
      inString = true;
      pendingComma = -1;
    }
    output += char;
    index += 1;
  }

  return output;
}

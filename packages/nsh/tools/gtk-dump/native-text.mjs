const unshown = /[\uFFFC\u2060]/g;
const shown = (character) => character !== "\uFFFC" && character !== "\u2060";

export const displayText = (native) => native.replace(unshown, "");

export function displayOffsets(native) {
  if (native === displayText(native)) return null;
  const offsets = [];
  for (let offset = 0; offset < native.length; offset += 1) {
    if (shown(native[offset])) offsets.push(offset);
  }
  return offsets;
}

export function nativeRange(offsets, start, end) {
  if (!offsets) return [start, end];
  if (start < 0 || end <= start || end > offsets.length) {
    throw new RangeError(`Display range ${start}..${end} is outside the native text`);
  }
  return [offsets[start], offsets[end - 1] + 1];
}

export function spanSelector(id, native) {
  const literal = native.replace(/[.*+?^${}()|[\]\\/>\r\n]/g, (character) => {
    if (character === ">" || character === "/" || character === "\r" || character === "\n") {
      return `\\x{${character.charCodeAt(0).toString(16)}}`;
    }
    return `\\${character}`;
  });
  return `view:${id} >> text:/^${literal}$/`;
}

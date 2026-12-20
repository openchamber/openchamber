export const RUNTIME = 'runtime.js';
export const BUNDLED_RUNTIME = 'desktop.js';
export const generatedChunk = /^desktop-[a-z0-9]+\.js(?:\.map)?$/i;
const RUNTIME_IMPORT = /(["'])\.\/(?:runtime|desktop)\.js\1/g;

export const unbundledServerView = (relative, content) => {
  if (relative === BUNDLED_RUNTIME || relative === `${BUNDLED_RUNTIME}.map` || generatedChunk.test(relative)) return null;
  return relative === 'index.js' ? Buffer.from(content.toString('utf8').replace(RUNTIME_IMPORT, `'./${RUNTIME}'`)) : content;
};

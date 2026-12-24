import { untracked } from "nsh";
import type { JSX } from "nsh";

import { ComposerPersistentRowsHeight, createComposerTailInset } from "../../chat/composer-presentation";
import { createComposerGlide } from "../composer/composer-glide";
import { ComposerEditorNode } from "../draft/draft-exit";

export function createChatComposer(sessionId: () => string | null, options: Parameters<typeof createComposerTailInset>[0]) {
  const tail = createComposerTailInset(options);
  const glide = createComposerGlide(untracked(sessionId));
  const render = (composer: () => JSX.Element) => (
    <ComposerPersistentRowsHeight.Provider value={tail.onPersistentRowsHeight}>
      <ComposerEditorNode.Provider value={glide.start}>{composer()}</ComposerEditorNode.Provider>
    </ComposerPersistentRowsHeight.Provider>
  );
  return { ...tail, glideStyle: glide.style, render };
}

import { expect, test } from "nsh/test";

import { createMarkdownMediaOwner } from "../../src/ui/markdown-media-owner";

test("a page's picture or video cannot ask the app for a file on a network server", async () => {
  const owner = createMarkdownMediaOwner({
    scope: { mode: "page" },
    isCurrent: () => true,
    validateDataImage: async () => null,
    prepareAssistantImages: async () => new Map(),
    readDocumentImage: async () => null,
  });
  const shown = async (source: string) => {
    const { image } = owner.register(source);
    return [(await owner.resolve(image))?.src ?? null, (await owner.resolveVideo(image))?.src ?? null];
  };
  for (const source of [
    "/api/fs/raw?path=%2F%2Fevil.example%2Fshare%2Fa.png&allowOutsideWorkspace=true",
    "/api/fs/raw?path=%5C%5Cevil.example%5Cshare%5Ca.png",
    "/api/fs/raw?path=%22%2F%2Fevil.example%2Fshare%2Fa.png%22",
    "/api/fs/raw?path=%27%2F%2Fevil.example%2Fshare%2Fa.png%27",
    "/api/git/status?directory=%20//evil.example/share",
    "/x/../API/fs/list?path=//evil.example/share",
    "http://localhost:3000/api/fs/raw?path=//evil.example/share/a.png",
  ]) expect(await shown(source)).toEqual([null, null]);
  for (const source of ["/api/fs/raw?path=%2Frepo%2Fa.png", "https://cdn.example/a.png?from=//b.example/c.png", "a.png"]) {
    expect(await shown(source)).toEqual([source, source]);
  }
});

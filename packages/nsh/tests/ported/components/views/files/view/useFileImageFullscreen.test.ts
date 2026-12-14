import { describe, expect, test } from "nsh/test";

import { fileImageFullscreenState } from "../../../../../../src/ported/components/views/files/view/useFileImageFullscreen";

type Shown = { path: string | null; image: boolean; svgSource: boolean; visible: boolean };
const IMAGE: Shown = { path: "/p/a.png", image: true, svgSource: false, visible: true };

// Replays the hook's render: `requested` is its state, reset when the render
// finds it should not be kept, as `if (requested && !keep) setRequested(false)`.
function fullscreen(isMobile = false, tabletLayout = false) {
  let requested = false;
  let last = { available: false, open: false };
  const show = (shown: Shown) => {
    const state = fileImageFullscreenState({
      requested, isMobile, tabletLayout, visible: shown.visible,
      hasSelectedFile: shown.path !== null, isSelectedImage: shown.image, isSvgSource: shown.svgSource,
    });
    if (requested && !state.keep) requested = false;
    last = { available: state.available, open: state.open };
    return last;
  };
  return { show, request: (shown: Shown) => { requested = true; return show(shown); } };
}

describe("useFileImageFullscreen", () => {
  test("an image preview offers it and opens on request", () => {
    const view = fullscreen();
    expect(view.show(IMAGE)).toEqual({ available: true, open: false });
    expect(view.request(IMAGE).open).toBe(true);
  });

  test("hiding the panel closes it, and showing the panel again does not reopen it", () => {
    const view = fullscreen();
    view.request(IMAGE);
    expect(view.show({ ...IMAGE, visible: false }).open).toBe(false);
    expect(view.show(IMAGE).open).toBe(false);
  });

  test("a step to a file that is not an image closes it for good", () => {
    const view = fullscreen();
    view.request(IMAGE);
    expect(view.show({ ...IMAGE, path: "/p/notes.md", image: false }).open).toBe(false);
    expect(view.show({ ...IMAGE, path: "/p/b.png" }).open).toBe(false);
  });

  test("an SVG switched to source keeps it open, though the button is not offered there", () => {
    const view = fullscreen();
    view.request({ ...IMAGE, path: "/p/logo.svg" });
    expect(view.show({ ...IMAGE, path: "/p/logo.svg", svgSource: true })).toEqual({ available: false, open: true });
  });

  test("the empty selection a step passes through keeps it open on the next image", () => {
    const view = fullscreen();
    view.request(IMAGE);
    expect(view.show({ ...IMAGE, path: null, image: false }).open).toBe(true);
    expect(view.show({ ...IMAGE, path: "/p/b.png" }).open).toBe(true);
  });

  test("the phone layout does not offer it, a tablet layout does", () => {
    expect(fullscreen(true, false).show(IMAGE).available).toBe(false);
    expect(fullscreen(true, true).show(IMAGE).available).toBe(true);
  });
});

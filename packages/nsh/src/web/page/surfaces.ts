import type { PageSeam } from "./seam";

const SURFACES = {
  settings: false,
  sidebar: false,
  chat: false,
  git: false,
  files: false,
  board: false,
  context: false,
  workflows: false,
  shell: false,
};

export type Surface = keyof typeof SURFACES;

export function pageDraws(surface: Surface, seam: PageSeam): boolean {
  const asked = new URLSearchParams(seam.root.ownerDocument.defaultView.location.search).get("page-dom");
  return asked === null ? SURFACES[surface] : asked.split(",").includes(surface);
}

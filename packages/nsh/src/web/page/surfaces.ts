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

export function asksFor(surface: Surface, search: string): boolean {
  const asked = new URLSearchParams(search).get("page-dom");
  const on = (name: Surface) => asked === null ? SURFACES[name] : asked.split(",").includes(name);
  return on(surface) && (surface !== "shell" || on("sidebar"));
}

type Around = { paged: boolean; inFrame: boolean };
export const pageKeeps = (surface: Surface, { paged, inFrame }: Around, search: string): boolean => asksFor(surface, search) || (paged && !inFrame);

export const pageDraws = (surface: Surface, seam: PageSeam): boolean => asksFor(surface, seam.root.ownerDocument.defaultView.location.search);

const isSurface = (name: string): name is Surface => Object.hasOwn(SURFACES, name);

export const asksForAny = (search: string): boolean => Object.keys(SURFACES).filter(isSurface).some((surface) => asksFor(surface, search));

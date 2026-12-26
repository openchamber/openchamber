import type { ControlHost } from "./components/kit";
import type { ListKit } from "./components/list";
import type { PageElement } from "./dom";

export type PieceKit = ControlHost & ListKit & {
  make(tag: string, name?: string, base?: string): PageElement;
  root(): PageElement;
};

export type PagePiece = (kit: PieceKit) => void;

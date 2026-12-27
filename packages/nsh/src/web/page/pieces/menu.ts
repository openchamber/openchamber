import { defineCss } from "../base-css";
import { defineCommand } from "../components/command";
import { createKit } from "../components/kit";
import { defineMenus, type MenuKit } from "../components/menu";
import { defineSelect } from "../components/select";
import type { PagePiece } from "../piece";
import { overlays } from "./popover";

declare module "../dom" {
  interface PageElement {
    dispatchEvent(event: PageEvent): boolean;
  }
  interface PageEvent {
    readonly isPrimary: boolean;
    readonly movementX: number;
    readonly movementY: number;
  }
  interface PageStyle {
    borderTopWidth: string;
    borderBottomWidth: string;
  }
  interface PageWindow {
    readonly PointerEvent: new (type: string, init: { pointerId: number; pointerType: string; bubbles: boolean; composed: boolean }) => PageEvent;
  }
}

defineCss(`
.pg-menu{overflow:hidden auto;flex-shrink:1;min-height:0;overscroll-behavior:contain;}
:where(.pg-select){max-width:100%;}
`);

export const menu: PagePiece = (host) => {
  const kit: MenuKit = { ...host, ...createKit(host), overlays: { open: (request) => overlays().open(request) } };
  defineMenus(kit);
  defineSelect(kit);
  defineCommand(kit);
};

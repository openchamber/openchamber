import { defineCss } from "../base-css";
import { createOverlayElement, definePopovers } from "../components/popover";
import { definePageElement } from "../elements";
import { createOverlays, type Overlays } from "../overlay";
import type { PagePiece } from "../piece";

declare module "../dom" {
  interface PageElement {
    readonly nextElementSibling: PageElement | null;
    getAnimations(): readonly { readonly finished: Promise<void> }[];
  }
  interface PageDocument {
    readonly documentElement: PageElement;
    createComment(text: string): PageElement;
  }
  interface PageWindow {
    readonly document: PageDocument;
    readonly devicePixelRatio: number;
    readonly IntersectionObserver: new (changed: (entries: readonly { target: PageElement; isIntersecting: boolean; intersectionRatio: number }[]) => void, options: { root?: PageElement | null; rootMargin: string; threshold?: number }) => { observe(element: PageElement): void; unobserve(element: PageElement): void; disconnect(): void };
  }
}

defineCss(`
:where(.pg [data-through]){display:contents;}
:where(.pg div:not(.nsh-v,.nsh-root,#app):has(>[data-through]>.absolute,>[data-through]>.pg-abs)){position:relative;}
.nsh-root>.nsh-v,.nsh-modal>.nsh-v{isolation:isolate;}
.pg-layer{pointer-events:none;isolation:isolate;}
:where(.pg-layer)>.pg-box{position:absolute;pointer-events:auto;}
.pg-layer.pg-at{right:auto;bottom:auto;width:100%;height:100%;}
.pg-layer.pg-at>.pg-box{position:absolute;inset:0 auto auto 0;}
.pg-backdrop{position:absolute;inset:0;}
`);

let installed: Overlays | undefined;

export const overlays = (): Overlays => installed!;

export const popover: PagePiece = (host) => {
  installed = createOverlays(host);
  const kit = { ...host, overlays: installed };
  definePopovers(kit);
  definePageElement("overlay", () => createOverlayElement(kit));
};

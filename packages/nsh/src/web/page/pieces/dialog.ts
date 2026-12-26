import { defineCss } from "../base-css";
import { defineDialogs } from "../components/dialog";
import type { EngineNode, Value } from "../dom";
import type { PagePiece } from "../piece";

declare module "../dom" {
  interface PageStyle {
    opacity: string;
    translate: string;
    scale: string;
    rotate: string;
    transform: string;
    transitionDuration: string;
  }
}

declare module "../seam" {
  interface PageSeam {
    insideModal(node: EngineNode, render: () => Value): Value;
    modal(node: EngineNode, hooks: { ask(event: Value): void; present(): void; leave(): number }): () => void;
  }
}

defineCss(`
.pg-d-fade>*,.pg-d-rise>*{transition:opacity .15s cubic-bezier(0,0,.2,1);}
.pg-d-rise>.pg-d-p{transition:opacity .15s cubic-bezier(0,0,.2,1),translate .32s cubic-bezier(.2,.8,.2,1);}
.pg-d-slide>*{transition:translate .35s cubic-bezier(.2,.8,.2,1);}
@starting-style{
.pg-d-fade>*,.pg-d-rise>*{opacity:0;}
.pg-d-rise>.pg-d-p,.pg-d-slide>*{translate:0 100%;}
.pg-d-fade>.pg-d-p>.pg-d-grows{scale:.98;}
}
.pg-d.pg-d-out.pg-d-fade>*,.pg-d.pg-d-out.pg-d-rise>*{opacity:0;}
.pg-d.pg-d-out.pg-d-slide>*{translate:0 100%;}
.pg-d.pg-d-out.pg-d-fade>.pg-d-p>.pg-d-grows{scale:.98;}
`);

export const dialog: PagePiece = (kit) => defineDialogs(kit);

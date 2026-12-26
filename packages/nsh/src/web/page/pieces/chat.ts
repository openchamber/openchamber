import { defineCss } from "../base-css";
import { defineToolBodies } from "../chat/tool-body";
import type { PagePiece } from "../piece";

declare module "../dom" {
  interface PageElement {
    readonly naturalWidth: number;
    readonly naturalHeight: number;
  }
  interface PageStyle {
    fontSize: string;
    fontWeight: string;
    gridRow: string;
    gridTemplateRows: string;
  }
}

defineCss(`
.pg-code{font-family:var(--md-mono,monospace);user-select:text;-webkit-user-select:text;}
.ch-out{display:block;padding:0.5rem;font-size:0.75rem;line-height:1rem;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--p-muted-foreground);}
.ch-out-plain{padding:0;line-height:1.375rem;}
.ch-out-done{color:var(--p-syntax-foreground);}
.ch-diff{flex-shrink:0;min-width:0;overflow:hidden;border-radius:6px;background:var(--p-tool-diff-bg);color:var(--p-syntax-foreground);--ch-size:12px;--ch-line:20px;}
.ch-db{display:block;padding-block:8px;font-size:var(--ch-size);line-height:var(--ch-line);text-align:left;}
.ch-db-split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);}
.ch-ds{display:grid;grid-row:1/-1;grid-template-rows:subgrid;grid-template-columns:minmax(0,1fr);}
.ch-ds:first-child{border-right:2px solid var(--p-tool-diff-bg);}
.ch-dl{display:flex;flex-direction:row;min-height:var(--ch-line);}
.ch-dn{box-sizing:border-box;flex:none;width:calc((var(--ch-digits) + 3)*1ch + 2px);padding-right:1ch;border-right:2px solid var(--p-tool-diff-bg);text-align:right;color:var(--p-tool-diff-number);user-select:none;-webkit-user-select:none;}
.ch-dn,.ch-dc{display:block;}
.ch-dc{flex:1 1 0;min-width:0;padding-inline:1ch;white-space:pre-wrap;overflow-wrap:anywhere;}
.ch-dl-old>.ch-dn{background:var(--p-tool-diff-deletion-gutter);color:var(--p-tool-diff-deletion);}
.ch-dl-old>.ch-dc{background:var(--p-tool-diff-deletion-row);}
.ch-dl-new>.ch-dn{background:var(--p-tool-diff-addition-gutter);color:var(--p-tool-diff-addition);}
.ch-dl-new>.ch-dc{background:var(--p-tool-diff-addition-row);}
.ch-dw{border-radius:3px;box-decoration-break:clone;-webkit-box-decoration-break:clone;}
.ch-dl-old .ch-dw{background:var(--p-tool-diff-deletion-emphasis);}
.ch-dl-new .ch-dw{background:var(--p-tool-diff-addition-emphasis);}
.ch-dl-gap>.ch-dn{background:var(--p-tool-diff-buffer-gutter);}
.ch-dl-gap>.ch-dc{background:repeating-linear-gradient(-45deg,transparent 0px,transparent 4.24px,var(--p-tool-diff-buffer) 4.24px,var(--p-tool-diff-buffer) 5.66px);}
.ch-dh{display:flex;flex-direction:row;align-items:center;height:24px;padding-left:calc((var(--ch-digits) + 4)*0.60205*var(--ch-size) + 10.83px);white-space:nowrap;color:var(--p-tool-diff-number);font-family:var(--p-font-sans);font-size:12px;line-height:12px;user-select:none;-webkit-user-select:none;}
`);

export const chat: PagePiece = (kit) => {
  defineToolBodies(kit);
};

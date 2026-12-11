import "nsh/base";

declare module "nsh/base" {
  interface TerminalProps {
    /** Links are pressed with Command (Apple platforms) or Control held: `http` and `https` addresses in the text and the program's own links (default false). */
    links?: boolean;
    /** A link was pressed: its address, an `http` or `https` one. The app opens it. */
    onLinkActivate?: (event: { url: string }) => void;
  }
}

import "nsh/base";

declare module "nsh/base" {
  interface TerminalProps {
    links?: boolean;
    onLinkActivate?: (event: { url: string }) => void;
  }
}

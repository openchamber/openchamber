import "nsh/base";

declare module "nsh/base" {
  interface TerminalRef {
    mouseReporting(): Promise<boolean>;
  }

  interface TerminalProps {
    reportMouse?: boolean;
    onMouseReportingChange?: (event: { enabled: boolean }) => void;
    onMiddleClick?: (event: { shift: boolean }) => void;
  }
}

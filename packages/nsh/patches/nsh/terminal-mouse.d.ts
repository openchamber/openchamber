import "nsh/base";

declare module "nsh/base" {
  interface TerminalRef {
    /** Whether the program asks for the mouse. */
    mouseReporting(): Promise<boolean>;
  }

  interface TerminalProps {
    /** The program gets the mouse while it asks for it, and Shift gives it back to the user (default false; read when the terminal is made). */
    reportMouse?: boolean;
    /** The program asked for the mouse, or no longer does. */
    onMouseReportingChange?: (event: { enabled: boolean }) => void;
    /** The middle button was pressed, and not for the program, with Shift or without. */
    onMiddleClick?: (event: { shift: boolean }) => void;
  }
}

import "nsh/base";

declare module "nsh/base" {
  interface TextViewCodeAction {
    /** Accessible name while the built-in copy action confirms a copy. Defaults to the ordinary label. */
    confirmedLabel?: string;
  }
}

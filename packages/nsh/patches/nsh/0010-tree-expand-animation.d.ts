import "nsh/base";

declare module "nsh/base" {
  interface TreeProps {
    /** How long the user's expanding and collapsing a folder takes, in milliseconds (default 0: at once, as with reduced motion). Goes before `reveal`. Read when the tree is made. */
    expandDuration?: number;
  }
}

import type { JSX } from "nsh";
import "nsh/base";

declare module "nsh/base" {
  interface EditorProps {
    highlightOccurrences?: boolean;
    stickyScopes?: readonly EditorFoldRange[];
    altBlockSelection?: boolean;
    changeGutterPresses?: boolean;
    onChangeGutterPress?: (event: { line: number }) => void;
  }
  interface EditorClasses {
    occurrence?: string;
    currentOccurrence?: string;
    unmatchedBracket?: string;
    stickyScopes?: string;
    stickyScopeLine?: string;
    stickyScopeNumber?: string;
  }
  interface EditorStyles {
    occurrence?: JSX.CSSProperties;
    currentOccurrence?: JSX.CSSProperties;
    unmatchedBracket?: JSX.CSSProperties;
    stickyScopes?: JSX.CSSProperties;
    stickyScopeLine?: JSX.CSSProperties;
    stickyScopeNumber?: JSX.CSSProperties;
  }
}

import type { Accessor, JSX, ViewRef } from "nsh";

import type { ShownTranscript } from "../stores/kept-transcript";
import type { PageSpan } from "../stores/transcript-search";
import { rem } from "../ui/root-size";
import type { ScrollGeometry } from "../ui/scroll-shadow";
import type { PromptContext } from "./message-contexts";
import type { ListPosition, RowAnchor } from "./open-position";
import type { Row } from "./rows";
import type { RunRewind } from "./RunActions";
import type { RowSelection } from "./TranscriptRows";

export type TranscriptView = {
  endPosition: (replyIsNew?: boolean) => Promise<ListPosition | null>;
  scrollToRow: (index: number, viewOffset: number) => void;
  /** Brings the anchor's row to its offset and holds it there while rows above it take their measured heights. */
  holdAnchor: (anchor: RowAnchor) => void;
  /** Brings a search match or a quote in the anchor's row to the middle of what shows between the top fade and the composer; the result stops it. */
  holdMatch: (anchor: RowAnchor, measure: () => Promise<PageSpan | null>) => () => void;
  anchor: () => RowAnchor | null;
  atEnd: () => boolean;
  toEnd: () => void;
  showBlock: (block: ViewRef) => void;
  sent: () => void;
  resetPosition: () => void;
};

export type TranscriptProps = {
  store: ShownTranscript;
  filePanelDirectory?: () => string;
  sessionDirectory?: () => string;
  runRewind?: RunRewind;
  openSession?: (sessionId: string, directory: string | null) => void;
  topInset?: number;
  tailReserve?: number;
  gutter?: string;
  gutterPx?: (viewportWidth: number) => number;
  gutterInsideColumn?: boolean;
  /** The view floating over the list's end, the composer. */
  floor?: () => ViewRef | null;
  /** Read once, when the list is made; off when the owner restores a remembered position. */
  initialScrollAtEnd?: boolean;
  onAtEndChange?: (atEnd: boolean) => void;
  /** Whether the list has scrolled off its top, as React's `useScrollShadow` decides it (more than 1 pt), for the top fade. */
  onScrolledChange?: (scrolled: boolean) => void;
  /** The rows' laid-out height with the insets, for a host that sizes the list to its content (the btw panel). */
  onScrollGeometry?: (geometry: ScrollGeometry) => void;
  onView?: (view: TranscriptView | null) => void;
  /** The reader started a wheel or drag scroll: a pending entry position must not move the view afterwards. */
  onUserScroll?: () => void;
  /** Makes the list itself a stop of the keyboard focus, as React's chat scroller is, and tells when it has the focus. */
  onFocusChange?: (focused: boolean) => void;
  /** The turn of the row at the top of the view, each time the reading position is measured. */
  onActiveTurn?: (turnId: string | null) => void;
  history?: { hasOlder: Accessor<boolean>; loading: Accessor<boolean>; loadOlder: () => void; testID?: string };
  /** Below the rows, scrolling with them (React's MessageList `listFooter`). */
  pinEnd?: boolean;
  hidden?: () => boolean;
  footer?: () => JSX.Element;
  /** React's TextSelectionMenu over the answers' text (Comment, Ask, Add to chat), for the live chat. */
  selectionMenu?: boolean;
  /** The phone transcript: assistant answers take the mobile web's 16/26 prose. */
  phone?: boolean;
  /** The main desktop transcript lets a wide native table use the whole chat viewport. */
  expandTables?: boolean;
  /** The classes of each row's full-width backdrop: the chat's background unless the host draws its own surface. */
  rowClass?: string;
  peek?: boolean;
  testID?: string;
  historyRead?: () => boolean;
  contextsOf?: (messageId: string) => readonly PromptContext[];
  selecting?: () => boolean;
  /** React's gutter checkbox per selectable row: null while the transcript is not selecting messages. */
  selectionOf?: (unit: { kind: "prompt"; messageId: string } | { kind: "answer"; turnId: string }) => RowSelection | null;
  renderActions?: (row: Accessor<Extract<Row, { kind: "user" | "footer" }>>, visible: Accessor<boolean>) => JSX.Element;
};

export const ANSWER_TOP = 4;
export const TAIL_RESERVE = 208;
/** The rows' width where the gutter takes its full 1.5rem: the message column, whatever the chat width setting says. */
export const messageColumnWidth = () => rem(45);
export const selectionGutter = () => rem(2.5);
export const HISTORY_REACH_VIEWPORTS = 2;
export const ALIGNED_WITHIN = 1;
export const SCROLLED_OFF_TOP = 1;
export const PAGE_NOTE_GAP = 12;
export const NO_EXPANDED_TABLES: string[] = [];
export const BLOCK_REVEAL_FRAMES = 12;
export const BLOCK_TOP_GAP = 48;

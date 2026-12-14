import React from "react";
import type { ViewRef } from "nsh";

import type { DiffData } from "@/components/views/diffView/types";

interface FileReviewNavigation<T> {
  path: (file: T) => string;
  staged?: (file: T) => boolean;
  directory?: (file: T) => string;
  isReviewed: (file: T) => boolean;
  toggle: (file: T, diff: DiffData | null) => void;
}

export type ChangedFileFocus = {
  editing?: boolean;
  inDialog?: boolean;
  surface?: "own" | "other";
  reviewFile?: { path: string; staged: boolean; directory?: string };
};

type Shortcut = "diff_next_file" | "diff_previous_file" | "diff_review_next_file";
type ShortcutHandler = (event: { defaultPrevented: boolean }) => boolean | void;

interface ChangedFileSteppingOptions<T> {
  visible: boolean;
  files: readonly T[];
  currentIndex: number;
  rootRef: React.RefObject<ViewRef | null>;
  onStep: (file: T) => void;
  review: FileReviewNavigation<T>;
  readFocus: () => ChangedFileFocus;
  bindShortcuts: (handlers: Record<Shortcut, ShortcutHandler>) => () => void;
}

export function useChangedFileStepping<T>({
  visible, files, currentIndex, rootRef, onStep, review, readFocus, bindShortcuts,
}: ChangedFileSteppingOptions<T>) {
  const stepTo = (file: T) => {
    const focus = readFocus();
    if (focus.reviewFile && focus.surface === "own") rootRef.current?.focus();
    onStep(file);
  };

  const findIndex = (path: string, staged?: boolean, directory?: string) => files.findIndex((file) => (
    review.path(file) === path && (!review.staged || review.staged(file) === staged)
    && (!review.directory || directory === undefined || review.directory(file) === directory)
  ));

  const toggleAndAdvance = (file: T, diff: DiffData | null) => {
    const wasReviewed = review.isReviewed(file);
    review.toggle(file, diff);
    if (wasReviewed) return;
    const index = findIndex(review.path(file), review.staged?.(file), review.directory?.(file));
    if (index < 0) return;
    const next = files.find((entry, position) => position > index && !review.isReviewed(entry));
    if (next !== undefined) stepTo(next);
  };

  const canStep = (focus: ChangedFileFocus) => visible && !focus.editing && !focus.inDialog;
  const step = (delta: -1 | 1) => {
    if (!canStep(readFocus())) return false;
    const nextIndex = currentIndex === -1
      ? (delta > 0 ? 0 : files.length - 1)
      : currentIndex + delta;
    const next = files[nextIndex];
    if (next !== undefined) stepTo(next);
  };
  const reviewNext: ShortcutHandler = (event) => {
    const focus = readFocus();
    if (!canStep(focus) || event.defaultPrevented || focus.surface === "other") return false;
    const target = focus.reviewFile;
    const index = target ? findIndex(target.path, target.staged, target.directory) : currentIndex;
    const current = files[index];
    if (current === undefined || review.isReviewed(current)) return false;
    toggleAndAdvance(current, null);
  };
  const handlers = React.useRef({ step, reviewNext });
  handlers.current = { step, reviewNext };
  React.useEffect(() => bindShortcuts({
    diff_next_file: () => handlers.current.step(1),
    diff_previous_file: () => handlers.current.step(-1),
    diff_review_next_file: (event) => handlers.current.reviewNext(event),
  }), [bindShortcuts]);

  return toggleAndAdvance;
}

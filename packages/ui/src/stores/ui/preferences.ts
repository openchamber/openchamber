import { z } from 'zod';
import type { DocumentAttachBehavior, FileEditorKeymap, LargeTextPasteBehavior } from './types';

export const clampContextEditorTreeWidth = (width: number): number =>
  Math.min(480, Math.max(200, Math.round(width)));

export const DEFAULT_LARGE_TEXT_PASTE_BEHAVIOR: LargeTextPasteBehavior = 'ask';

export const normalizeLargeTextPasteBehavior = (value: unknown): LargeTextPasteBehavior => {
  if (value === 'attach' || value === 'inline' || value === 'ask' || value === 'inline-double-paste') {
    return value;
  }
  return DEFAULT_LARGE_TEXT_PASTE_BEHAVIOR;
};

export const DEFAULT_DOCUMENT_ATTACH_BEHAVIOR: DocumentAttachBehavior = 'ask';

export const documentAttachBehaviorSchema = z.enum(['ask', 'save', 'convert']).catch(DEFAULT_DOCUMENT_ATTACH_BEHAVIOR);

export function normalizeFileEditorKeymap(value: unknown): FileEditorKeymap {
  return value === 'vim' ? 'vim' : 'default';
}

export const DEFAULT_SELECTION_APPROVAL_TEXT = 'Sounds good';

export const DEFAULT_EDITOR_FONT_SIZE = 12;

export const DEFAULT_CONTEXT_EDITOR_TREE_WIDTH = 208;

export const DEFAULT_GIT_SIDEBAR_WIDTH = 290;

export const clampGitSidebarWidth = (width: number): number =>
  Number.isNaN(Number(width)) ? DEFAULT_GIT_SIDEBAR_WIDTH : Math.min(560, Math.max(200, Math.round(Number(width))));

export const DEFAULT_WORKFLOWS_SIDEBAR_WIDTH = 256;

export const clampWorkflowsSidebarWidth = (width: number): number =>
  Number.isNaN(Number(width)) ? DEFAULT_WORKFLOWS_SIDEBAR_WIDTH : Math.min(480, Math.max(200, Math.round(Number(width))));

import React from "react";
import type { InputRef, ViewRef } from "nsh";

type SessionRowRenameInput = {
  isEditing: boolean;
  sessionRowKey: string;
  editTitle: string;
  handleSaveEdit: (titleOverride?: string) => void;
};

export function useSessionRowRename({ isEditing, sessionRowKey, editTitle, handleSaveEdit }: SessionRowRenameInput) {
  const handleSaveEditRef = React.useRef(handleSaveEdit);
  handleSaveEditRef.current = handleSaveEdit;
  const renameDraft = editTitle;
  const renameDraftRef = React.useRef(renameDraft);
  renameDraftRef.current = renameDraft;
  const isEditingRef = React.useRef(isEditing);
  isEditingRef.current = isEditing;
  const renameTargetRef = React.useRef<string | null>(null);
  const pendingRenameSelectRef = React.useRef(false);
  const renameInputRef = React.useRef<InputRef | null>(null);
  const formRef = React.useRef<ViewRef | null>(null);

  const selectPendingRename = React.useCallback(() => {
    const input = renameInputRef.current;
    if (!isEditingRef.current || !pendingRenameSelectRef.current || !input) return;
    pendingRenameSelectRef.current = false;
    input.focus();
    input.setSelection(0, renameDraftRef.current.length);
  }, []);

  const bindRenameInput = React.useCallback((input: InputRef | null) => {
    renameInputRef.current = input;
    selectPendingRename();
  }, [selectPendingRename]);

  const bindForm = React.useCallback((form: ViewRef | null) => {
    formRef.current = form;
  }, []);

  const handleFormFocusOut = React.useCallback(() => {
    if (!isEditingRef.current || !formRef.current) return;
    handleSaveEditRef.current(renameDraftRef.current);
  }, []);

  React.useLayoutEffect(() => {
    if (!isEditing) {
      if (renameTargetRef.current === sessionRowKey) {
        renameTargetRef.current = null;
      }
      return;
    }
    if (renameTargetRef.current === sessionRowKey) return;
    renameTargetRef.current = sessionRowKey;
    pendingRenameSelectRef.current = true;
  }, [editTitle, isEditing, sessionRowKey]);

  React.useLayoutEffect(() => {
    selectPendingRename();
  }, [editTitle, isEditing, renameDraft, selectPendingRename]);

  return { formRef, renameInputRef, bindForm, bindRenameInput, handleFormFocusOut };
}

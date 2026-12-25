export const isVimEditorEventTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  const editor = target.closest('.cm-editor');
  return Boolean(editor?.isConnected && editor.querySelector('.cm-vim-panel'));
};

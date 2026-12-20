import React from 'react';

const toEditorText = (content: string) => content.replace(/\r\n?/g, '\n');

const isUniformCrlf = (content: string) => content.includes('\r\n') && !/[\r\n]/.test(content.replaceAll('\r\n', ''));

export function useSupportingFileDialog() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [fileName, setFileName] = React.useState('');
  const [content, setContent] = React.useState('');
  const [editingPath, setEditingPath] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [loadedContent, setLoadedContent] = React.useState('');
  const [savesCrlf, setSavesCrlf] = React.useState(false);
  const session = React.useRef(0);

  const show = (path: string | null, text: string) => {
    setEditingPath(path);
    setFileName(path ?? '');
    const editorText = toEditorText(text);
    setContent(editorText);
    setLoadedContent(editorText);
    setSavesCrlf(path !== null && isUniformCrlf(text));
    setIsOpen(true);
  };

  const dismiss = () => {
    session.current += 1;
    setIsLoading(false);
    setIsOpen(false);
    setEditingPath(null);
  };

  const load = async (path: string, read: () => Promise<string>, onFailure: () => void) => {
    const opened = session.current;
    show(path, '');
    setIsLoading(true);
    try {
      const text = await read();
      if (opened !== session.current) return;
      show(path, text);
      setIsLoading(false);
    } catch {
      if (opened !== session.current) return;
      onFailure();
      dismiss();
    }
  };

  return {
    isOpen,
    fileName,
    setFileName,
    content,
    setContent,
    editingPath,
    isLoading,
    hasChanges: editingPath === null ? fileName.trim() !== '' : content !== loadedContent,
    getContentToSave: () => (savesCrlf ? content.replaceAll('\n', '\r\n') : content),
    show,
    load,
    dismiss,
  };
}

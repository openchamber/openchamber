import React from 'react';
import { toastContextFileOpenFailure } from '@/lib/contextFileOpenGuard';
import { isVSCodeRuntime } from '@/lib/desktop';
import { getRelativeFilePath } from '@/lib/path-utils';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { checkFileReference, isLookupableFilePath, lookupFilesByName } from '@/components/chat/fileReferenceStat';
import { useMarkdownPresentation, type FileReferenceSource } from '@/components/chat/markdown/MarkdownPresentationContext';
import { resolveMarkdownFile, useOpenMarkdownFile } from '@/components/chat/markdown/markdownFileReferences';

export function useConfirmedInlineFile(raw: string, inputKind: FileReferenceSource = 'path'): string | null {
  const { directory, fileReferences, confirmFile } = useMarkdownPresentation();
  const runtimeKey = getRuntimeKey();
  const [confirmed, setConfirmed] = React.useState<{ raw: string; inputKind: FileReferenceSource; directory: string; runtimeKey: string; path: string } | null>(null);
  React.useEffect(() => {
    if (!fileReferences) return;
    let active = true;
    void confirmFile(raw, inputKind).then((path) => {
      if (active && runtimeKey === getRuntimeKey()) setConfirmed(path ? { raw, inputKind, directory, runtimeKey, path } : null);
    });
    return () => { active = false; };
  }, [raw, inputKind, directory, fileReferences, runtimeKey, confirmFile]);
  return fileReferences && confirmed?.raw === raw && confirmed.inputKind === inputKind && confirmed.directory === directory && confirmed.runtimeKey === runtimeKey ? confirmed.path : null;
}

export function useOpenTappedMarkdownFile() {
  const { directory } = useMarkdownPresentation();
  const open = useOpenMarkdownFile();
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return React.useCallback(async (raw: string, isActive: () => boolean = () => true, inputKind: FileReferenceSource = 'path', openExternally = false, confirmed: string | null = null) => {
    const reference = resolveMarkdownFile(raw, directory, 'click', inputKind);
    if (!reference) return;
    if (confirmed === reference.resolvedPath) {
      await open(raw, confirmed, openExternally, inputKind);
      return;
    }
    const runtimeKey = getRuntimeKey();
    let target = confirmed ?? reference.resolvedPath;
    let check = await checkFileReference(target, directory);
    if (confirmed && check === 'missing') {
      target = reference.resolvedPath;
      check = await checkFileReference(target, directory);
    }
    const named = check === 'missing' && isLookupableFilePath(reference.path)
      ? await lookupFilesByName(reference.path, directory, true)
      : [];
    if (!mounted.current || !isActive() || getRuntimeKey() !== runtimeKey) return;
    if (check === 'failed' && isVSCodeRuntime()) await open(raw, target, openExternally, inputKind);
    else if (check === 'failed' || !named) toastContextFileOpenFailure(target, { reason: 'unreadable', message: null });
    else if (named.length > 1) toastContextFileOpenFailure(target, { reason: 'ambiguous', paths: named.map((path) => getRelativeFilePath(path, directory)) });
    else if (check === 'missing' && named.length === 0) toastContextFileOpenFailure(target, { reason: 'missing' });
    else await open(raw, named[0] ?? target, openExternally, inputKind);
  }, [directory, open]);
}

import React from 'react';
import type { EditorView } from '@codemirror/view';
import { prepareFileEditorContent } from '@/components/views/fileEditorContent';
import { getGitBlame, type GitBlameResult } from '@/lib/gitBlameApi';
import { setLineBlame } from '@/lib/codemirror/lineBlame';
import { isFilePathWithinDirectory } from '@/lib/path-utils';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { sessionEvents } from '@/lib/sessionEvents';
import { useGitStore } from '@/stores/useGitStore';

type LoadedBlame = { document: string; blame: GitBlameResult; text: string };

const comparableText = (text: string) => prepareFileEditorContent(text.replace(/^\uFEFF/, '')).content;

const describesText = (blame: GitBlameResult, text: string) => (
  blame.kind === 'blame' && comparableText(blame.text) === comparableText(text)
);

export function useLineBlame({ enabled, directory, path, revision, savedText, viewRef, viewReadyNonce }: {
  enabled: boolean;
  directory: string | null;
  path: string | null;
  revision: number;
  savedText: string;
  viewRef: React.RefObject<EditorView | null>;
  viewReadyNonce: number;
}): void {
  const statusKey = useGitStore((state) => {
    if (!enabled || !directory || !path) return null;
    const repository = state.directories.get(directory);
    if (repository?.isGitRepo === false) return null;
    const status = repository?.status;
    const entry = status?.files.find((file) => file.path === path || file.path.endsWith(`/${path}`)) ?? null;
    return JSON.stringify([status?.headCommit ?? null, status?.current ?? null, status?.ahead ?? null, status?.behind ?? null, entry]);
  });
  const document = directory && path && statusKey ? JSON.stringify([getRuntimeKey(), directory, path, revision]) : null;
  const savedTextRef = React.useRef(savedText);
  savedTextRef.current = savedText;
  const [loaded, setLoaded] = React.useState<LoadedBlame | null>(null);
  const [repositoryRevision, setRepositoryRevision] = React.useState(0);
  const watching = document !== null;

  React.useEffect(() => {
    if (!watching || !directory) return;
    return sessionEvents.onGitRefreshHint((hint) => {
      if (hint.paths?.length) return;
      if (isFilePathWithinDirectory(directory, hint.directory) || isFilePathWithinDirectory(hint.directory, directory)) {
        setRepositoryRevision((value) => value + 1);
      }
    });
  }, [directory, watching]);

  React.useEffect(() => {
    if (!document || !directory || !path) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    const runtime = getRuntimeKey();
    getGitBlame(directory, path).then((blame) => {
      if (cancelled || getRuntimeKey() !== runtime) return;
      setLoaded(describesText(blame, savedText) ? { document, blame, text: savedText } : null);
    }, () => {
      if (!cancelled) setLoaded(null);
    });
    return () => {
      cancelled = true;
    };
  }, [directory, document, path, repositoryRevision, savedText, statusKey]);

  React.useEffect(() => {
    const current = loaded && loaded.document === document && loaded.text === savedTextRef.current ? loaded : null;
    viewRef.current?.dispatch({ effects: setLineBlame.of(current && { blame: current.blame, baseline: current.text }) });
  }, [document, loaded, viewReadyNonce, viewRef]);
}

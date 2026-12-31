import { useGeneratedVideoSource, useSessionVideoSource } from '@/hooks/useSessionVideoSource';
import { useI18n } from '@/lib/i18n';
import type { SessionImage } from '@/lib/opencode/session-images';
import { savedVideoPaths, type VideoNotice } from '@/lib/opencode/session-notices';

function VideoPath({ path }: { path: string }) {
  return <div dir="auto" className="truncate font-mono typography-code text-muted-foreground" title={path}>{path}</div>;
}

export function SessionVideo({ source, directory, name, path }: {
  source: SessionImage['source']; directory: string; name: string; path?: string;
}) {
  const { t } = useI18n();
  const { url, onError, onLoadedMetadata } = useSessionVideoSource(source, directory);
  if (url) {
    return <video controls playsInline preload="metadata" aria-label={name} src={url} onError={onError} onLoadedMetadata={onLoadedMetadata}
      className="max-h-[50dvh] w-full rounded-md object-contain" />;
  }
  return (
    <div className="min-w-0 space-y-1">
      <div className="typography-meta text-muted-foreground">{t(url === null ? 'filesView.error.previewUnavailable' : 'common.loading')}</div>
      {url === null && path && <VideoPath path={path} />}
    </div>
  );
}

function GeneratedClip({ notice, directory }: { notice: VideoNotice; directory: string }) {
  const source = useGeneratedVideoSource(notice, directory);
  const path = notice.path ?? '';
  return (
    <div className="min-w-0 space-y-1">
      <SessionVideo source={source} directory={directory} name={path} />
      <VideoPath path={path} />
    </div>
  );
}

export function GeneratedVideo({ notice, directory }: { notice: VideoNotice; directory: string }) {
  const saved = savedVideoPaths(notice);
  return (
    <div className="min-w-0 space-y-3">
      {(saved.length ? saved : [notice.path]).map((path) => <GeneratedClip key={path} notice={{ ...notice, path }} directory={directory} />)}
    </div>
  );
}

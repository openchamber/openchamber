import { computed, Image, signal } from "nsh";
import type { ImageProps, JSX } from "nsh";
import { useEffect, useState } from "react";

import type { ProjectEntry } from "@/lib/api/types";
import { toDataUrl } from "@/lib/relay/inline-document";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getRuntimeApiBaseUrl, getRuntimeKey } from "@/lib/runtime-switch";
import { useHook } from "../../state/hooks/use-hook";

type IconProject = Pick<ProjectEntry, "id" | "iconImage">;
type ImageOptions = { themeVariant?: "light" | "dark"; iconColor?: string };
type CacheEntry = { pending: Promise<string | null>; source?: string };
type LoadedSource = { key: string; source: string };

const CACHE_LIMIT = 200;
const sources = new Map<string, CacheEntry>();

function loadSource(key: string, path: string, query: string): Promise<string | null> {
  const cached = sources.get(key);
  if (cached) return cached.pending;

  const pending = runtimeFetch(path, { headers: { Accept: "image/*" }, query: new URLSearchParams(query) })
    .then(async (response) => {
      if (!response.ok) return null;
      const blob = await response.blob();
      return blob.type.startsWith("image/") ? toDataUrl(blob) : null;
    })
    .catch(() => null)
    .then((source) => {
      const entry = sources.get(key);
      if (entry?.pending === pending) {
        if (source === null) sources.delete(key);
        else entry.source = source;
      }
      return source;
    });
  sources.set(key, { pending });
  if (sources.size > CACHE_LIMIT) {
    const oldest = sources.keys().next().value;
    if (oldest !== undefined) sources.delete(oldest);
  }
  return pending;
}

export function useProjectIconImageSource(project: IconProject, options?: ImageOptions): string | null {
  const updatedAt = project.iconImage?.updatedAt;
  const path = project.id && updatedAt && updatedAt > 0 ? `/api/projects/${encodeURIComponent(project.id)}/icon` : null;
  const params = new URLSearchParams({ v: String(updatedAt) });
  const iconColor = options?.iconColor?.trim();
  if (iconColor) params.set("iconColor", iconColor);
  if (options?.themeVariant) params.set("theme", options.themeVariant);
  const query = params.toString();
  const key = path ? JSON.stringify([getRuntimeKey(), getRuntimeApiBaseUrl(), path, query]) : null;
  const [loaded, setLoaded] = useState<LoadedSource | null>(null);
  useEffect(() => {
    if (!key || !path) return;
    let active = true;
    void loadSource(key, path, query).then((source) => {
      if (active && source !== null) setLoaded({ key, source });
    });
    return () => { active = false; };
  }, [key, path, query]);
  if (!key) return null;
  return sources.get(key)?.source ?? (loaded?.key === key ? loaded.source : null);
}

type ProjectIconImageProps = {
  project: IconProject;
  options?: ImageOptions;
  className?: string;
  alt?: string;
  draggable?: boolean;
  fallback?: JSX.Element;
  onError?: ImageProps["onError"];
};

export function ProjectIconImage(props: ProjectIconImageProps) {
  const source = useHook(() => useProjectIconImageSource(props.project, props.options));
  const attempt = computed(() => ({ source: source(), id: props.project.id, version: props.project.iconImage?.updatedAt }));
  const failed = signal<ReturnType<typeof attempt> | null>(null);

  return () => {
    const current = attempt();
    if (!current.source || failed() === current) return props.fallback ?? null;
    return (
      <Image
        src={current.source}
        class={props.className}
        role={props.alt ? "image" : undefined}
        accessibilityLabel={props.alt || undefined}
        accessibilityElementsHidden={!props.alt}
        onError={(event) => {
          if (attempt() !== current) return;
          failed.set(current);
          props.onError?.(event);
        }}
      />
    );
  };
}

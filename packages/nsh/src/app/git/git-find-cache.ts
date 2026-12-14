import type { DiffFindNestedSources, DiffFindSource } from "@/components/views/diffFind/useDiffFind";

type LoadResult = Awaited<ReturnType<DiffFindSource["load"]>>;

type ReadResult =
  | { kind: "pending" }
  | { kind: "failed" }
  | { kind: "patch"; diff: Exclude<LoadResult, DiffFindNestedSources> }
  | { kind: "nested"; reads: FindRead[] };

export type FindRead = {
  generation: number;
  source: DiffFindSource;
  result: ReadResult;
};

export type FindCache = {
  generation: number;
  sources: readonly DiffFindSource[];
  reads: FindRead[];
};

export function syncFindReads(cache: FindCache, sources: readonly DiffFindSource[]): FindCache {
  if (cache.sources === sources || (cache.sources.length === sources.length && sources.every((source, index) => {
    const previous = cache.sources[index];
    return source.filePath === previous.filePath && source.revision === previous.revision && source.layout === previous.layout;
  }))) return cache;
  const previous = new Map(cache.reads.map((read) => [read.source.filePath, read]));
  let generation = cache.generation;
  const reads = sources.map((source): FindRead => {
    const existing = previous.get(source.filePath);
    if (existing && existing.source.revision === source.revision) return { ...existing, source };
    return { generation: ++generation, source, result: { kind: "pending" } };
  });
  return { generation, sources, reads };
}

export function settleFindRead(reads: FindRead[], target: FindRead, value: LoadResult | undefined): FindRead[] {
  let changed = false;
  const updated = reads.map((read): FindRead => {
    if (read.generation !== target.generation) return read;
    if (read.result.kind === "nested") {
      const children = settleFindRead(read.result.reads, target, value);
      if (children === read.result.reads) return read;
      changed = true;
      return { ...read, result: { kind: "nested", reads: children } };
    }
    if (read.source.filePath !== target.source.filePath || read.result.kind !== "pending") return read;
    changed = true;
    if (value === undefined) return { ...read, result: { kind: "failed" } };
    if (value && "nestedSources" in value) {
      const children = value.nestedSources.map((source): FindRead => ({
        generation: read.generation, source, result: { kind: "pending" },
      }));
      return { ...read, result: { kind: "nested", reads: children } };
    }
    return { ...read, result: { kind: "patch", diff: value } };
  });
  return changed ? updated : reads;
}

export function leafFindReads(reads: FindRead[]): FindRead[] {
  return reads.flatMap((read) => read.result.kind === "nested" ? leafFindReads(read.result.reads) : [read]);
}

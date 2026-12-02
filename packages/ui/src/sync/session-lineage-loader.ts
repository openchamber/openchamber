import type { Session } from "@/lib/opencode/model"

type LineageLoader = (sessionIds: Iterable<string>) => Promise<boolean>
type DirectoryChildLoader = (directory: string, activeIds: readonly string[]) => Promise<Session[] | null>

const loadedAlready: LineageLoader = async () => true

let childrenLoader: LineageLoader = loadedAlready
let lineageLoader: LineageLoader = loadedAlready
let directoryChildLoader: DirectoryChildLoader = async () => []

export const setSessionLineageLoaders = (loaders: {
  children: LineageLoader
  lineage: LineageLoader
  directoryChildren: DirectoryChildLoader
}): void => {
  childrenLoader = loaders.children
  lineageLoader = loaders.lineage
  directoryChildLoader = loaders.directoryChildren
}

export const loadSessionChildren = (sessionIds: Iterable<string>): Promise<boolean> => childrenLoader(sessionIds)

export const loadSessionLineage = (sessionIds: Iterable<string>): Promise<boolean> => lineageLoader(sessionIds)

export const readDirectoryWindowChildren: DirectoryChildLoader = (directory, activeIds) => directoryChildLoader(directory, activeIds)

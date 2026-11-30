type LineageLoader = (sessionIds: Iterable<string>) => Promise<boolean>

const loadedAlready: LineageLoader = async () => true

let childrenLoader: LineageLoader = loadedAlready
let lineageLoader: LineageLoader = loadedAlready

export const setSessionLineageLoaders = (loaders: { children: LineageLoader; lineage: LineageLoader }): void => {
  childrenLoader = loaders.children
  lineageLoader = loaders.lineage
}

export const loadSessionChildren = (sessionIds: Iterable<string>): Promise<boolean> => childrenLoader(sessionIds)

export const loadSessionLineage = (sessionIds: Iterable<string>): Promise<boolean> => lineageLoader(sessionIds)

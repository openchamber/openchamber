type ChildWindowHolder = { holds: number }

export const acquireChildWindowHold = (holder: ChildWindowHolder): (() => boolean) => {
  holder.holds += 1
  let released = false
  return () => {
    if (released) return false
    released = true
    holder.holds -= 1
    return true
  }
}

export const whileChildWindowHeld = async <T>(holder: ChildWindowHolder, read: () => Promise<T>): Promise<T> => {
  const release = acquireChildWindowHold(holder)
  try {
    return await read()
  } finally {
    release()
  }
}

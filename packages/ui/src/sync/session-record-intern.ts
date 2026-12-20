import type { GlobalSessionRecord } from "@/stores/globalSessions"

type JsonValue = string | number | boolean | null | undefined | readonly JsonValue[] | { readonly [key: string]: JsonValue }

const isJsonArray = (value: JsonValue): value is readonly JsonValue[] => Array.isArray(value)

const isSameJsonValue = (left: JsonValue, right: JsonValue): boolean => {
  if (Object.is(left, right)) return true
  if (!(left instanceof Object) || !(right instanceof Object)) return false
  if (isJsonArray(left) || isJsonArray(right)) {
    if (!isJsonArray(left) || !isJsonArray(right) || left.length !== right.length) return false
    return left.every((item, index) => isSameJsonValue(item, right[index]))
  }
  let leftCount = 0
  for (const key in left) {
    leftCount += 1
    if (!Object.hasOwn(right, key) || !isSameJsonValue(left[key], right[key])) return false
  }
  let rightCount = 0
  for (const _key in right) rightCount += 1
  return leftCount === rightCount
}

const MAX_VERSIONS_PER_SESSION = 4

const internedRecords = new Map<string, WeakRef<GlobalSessionRecord>[]>()
const forgetCollected = new FinalizationRegistry<string>((key) => {
  const live = internedRecords.get(key)?.filter((candidate) => candidate.deref() !== undefined) ?? []
  if (live.length === 0) internedRecords.delete(key)
  else internedRecords.set(key, live)
})

export const internSessionRecord = (runtimeKey: string, record: GlobalSessionRecord): GlobalSessionRecord => {
  const key = `${runtimeKey}\u0000${record.id}`
  const candidates = internedRecords.get(key) ?? []
  for (const candidate of candidates) {
    const known = candidate.deref()
    if (known && isSameJsonValue(known, record)) return known
  }
  const live = candidates.filter((candidate) => candidate.deref() !== undefined).slice(-(MAX_VERSIONS_PER_SESSION - 1))
  live.push(new WeakRef(record))
  internedRecords.set(key, live)
  forgetCollected.register(record, key)
  return record
}

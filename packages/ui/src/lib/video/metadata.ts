import { formatFileSize } from "@/lib/fileSize"
import { withDeadline } from "@/lib/timing/withDeadline"

export type VideoMetadata = {
  sizeBytes: number
  duration?: number
  width?: number
  height?: number
  fps?: number
  hasAudio?: boolean
}

type Details = Omit<VideoMetadata, "sizeBytes">
const HEADER_BYTES = 128 * 1024
const MAX_MOVIE_BYTES = 512 * 1024

const validRate = (rate: number) => rate >= 0.01 && rate <= 1000 ? rate : undefined

export function formatVideoMetadata(video: VideoMetadata): string {
  const { sizeBytes, duration, width, height, fps, hasAudio } = video
  const fields = sizeBytes >= 1024 ? [formatFileSize(sizeBytes).replace(/\.0 MB$/, " MB")] : []
  if (duration && Number.isFinite(duration) && duration > 0) fields.push(`${Number(duration.toFixed(2))}s`)
  if (width && height) fields.push(`${width}x${height}`)
  if (fps && validRate(fps)) fields.push(`${Number(fps.toFixed(2))} fps`)
  if (hasAudio !== undefined) fields.push(hasAudio ? "audio" : "no audio")
  return `${fields.length ? `${fields.join(", ")}; ` : ""}${sizeBytes} bytes`
}

const view = (data: DataView, start: number, length: number) => {
  if (start + length > data.byteLength) throw new RangeError("Truncated video header")
  return new DataView(data.buffer, data.byteOffset + start, length)
}

const fourCC = (data: DataView, offset: number) => String.fromCharCode(
  data.getUint8(offset), data.getUint8(offset + 1), data.getUint8(offset + 2), data.getUint8(offset + 3),
)

function mp4Box(data: DataView, offset: number, end: number) {
  const type = fourCC(data, offset + 4)
  const size = data.getUint32(offset)
  const start = offset + (size === 1 ? 16 : 8)
  const next = size === 0 ? end : offset + (size === 1 ? Number(data.getBigUint64(offset + 8)) : size)
  if (next < start || next > end) throw new RangeError("Invalid MP4 box")
  return { type, start, next }
}

function* boxes(data: DataView, name: string) {
  for (let offset = 0; offset < data.byteLength;) {
    const { type, start, next } = mp4Box(data, offset, data.byteLength)
    if (type === name) yield view(data, start, next - start)
    offset = next
  }
}

function child(data: DataView, name: string): DataView {
  const result = boxes(data, name).next()
  if (result.done) throw new Error(`Missing ${name}`)
  return result.value
}

function mp4Tracks(movie: DataView): Details {
  let video: Details | undefined
  let hasAudio = false
  for (const track of boxes(movie, "trak")) {
    const media = child(track, "mdia")
    const handler = fourCC(child(media, "hdlr"), 8)
    if (handler === "soun") hasAudio = true
    if (handler !== "vide" || video) continue
    const tkhd = child(track, "tkhd")
    const mdhd = child(media, "mdhd")
    const wide = mdhd.getUint8(0) === 1
    const timescale = mdhd.getUint32(wide ? 20 : 12)
    const ticks = wide ? Number(mdhd.getBigUint64(24)) : mdhd.getUint32(16)
    const duration = ticks / timescale
    const table = child(child(media, "minf"), "stbl")
    const samples = child(table, "stsz").getUint32(8)
    video = {
      width: tkhd.getUint16(tkhd.byteLength - 8),
      height: tkhd.getUint16(tkhd.byteLength - 4),
      duration: Number.isFinite(duration) && ticks !== 0xffffffff && ticks < Number.MAX_SAFE_INTEGER ? duration : undefined,
      fps: validRate(samples / duration),
    }
  }
  return video ? { ...video, hasAudio } : {}
}

function vint(data: DataView, offset: number, id: boolean) {
  const first = data.getUint8(offset)
  const length = Math.clz32(first) - 23
  if (length > (id ? 4 : 8)) throw new RangeError("Invalid WebM header")
  let value = id ? first : first & (255 >> length)
  for (let i = 1; i < length; i++) value = value * 256 + data.getUint8(offset + i)
  return { value, next: offset + length }
}

function* elements(data: DataView, partial = false) {
  for (let offset = 0; offset < data.byteLength;) {
    const id = vint(data, offset, true)
    const { value: length, next } = vint(data, id.next, false)
    if (partial && id.value === 0x18538067) {
      yield { id: id.value, data: view(data, next, data.byteLength - next) }
      return
    }
    if (partial && next + length > data.byteLength) return
    yield { id: id.value, data: view(data, next, length) }
    offset = next + length
  }
}

function uint(data: DataView) {
  if (data.byteLength > 8) throw new RangeError("Invalid WebM integer")
  let value = 0
  for (let i = 0; i < data.byteLength; i++) value = value * 256 + data.getUint8(i)
  return value
}

function webmTracks(header: DataView): Details {
  const video: Details = {}
  for (const segment of elements(header, true)) {
    if (segment.id !== 0x18538067) continue
    for (const block of elements(segment.data, true)) {
      if (block.id === 0x1f43b675) break
      if (block.id === 0x1549a966) {
        let scale = 1_000_000
        let duration = 0
        for (const { id, data } of elements(block.data)) {
          if (id === 0x2ad7b1) scale = uint(data)
          if (id === 0x4489) duration = data.byteLength === 4 ? data.getFloat32(0) : data.getFloat64(0)
        }
        const seconds = duration * scale / 1e9
        if (Number.isFinite(seconds) && seconds > 0) video.duration = seconds
      }
      if (block.id !== 0x1654ae6b) continue
      let audio = false
      for (const entry of elements(block.data)) {
        if (entry.id !== 0xae) continue
        let type: number | undefined
        let frameDuration: number | undefined
        for (const { id, data } of elements(entry.data)) {
          if (id === 0x83) type = uint(data)
          if (id === 0x23e383) frameDuration = uint(data)
          if (id === 0xe0) {
            for (const field of elements(data)) {
              if (field.id === 0xb0) video.width = uint(field.data)
              if (field.id === 0xba) video.height = uint(field.data)
            }
          }
        }
        if (!type) return {}
        if (type === 2) audio = true
        if (type === 1 && frameDuration) video.fps = validRate(1e9 / frameDuration)
      }
      if (video.width && video.height) video.hasAudio = audio
    }
  }
  return video
}

async function containerDetails(file: Blob): Promise<Details> {
  const header = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer())
  if (header.getUint32(0) === 0x1a45dfa3) return webmTracks(header)
  for (let offset = 0; offset < file.size;) {
    const { type, start, next } = mp4Box(header, offset, file.size)
    if (type === "moov") {
      if (next - start > MAX_MOVIE_BYTES) return {}
      return mp4Tracks(next <= header.byteLength ? view(header, start, next - start)
        : new DataView(await file.slice(start, next).arrayBuffer()))
    }
    offset = next
    if (offset + 16 > header.byteLength && offset < file.size) {
      const tail = new DataView(await file.slice(offset, offset + MAX_MOVIE_BYTES).arrayBuffer())
      return mp4Tracks(child(tail, "moov"))
    }
  }
  return {}
}

export async function probeVideoMetadata(file: Blob): Promise<VideoMetadata> {
  const result: VideoMetadata = { sizeBytes: file.size }
  const browser: Details = {}
  let video: HTMLVideoElement | undefined
  let url: string | undefined
  const loaded = new Promise<void>((resolve) => {
    if (!("document" in globalThis)) return resolve()
    const element = document.createElement("video")
    video = element
    element.preload = "metadata"
    element.onerror = () => resolve()
    element.onloadedmetadata = () => {
      if (Number.isFinite(element.duration) && element.duration > 0) browser.duration = element.duration
      if (element.videoWidth && element.videoHeight) {
        browser.width = element.videoWidth
        browser.height = element.videoHeight
      }
      resolve()
    }
    url = URL.createObjectURL(file)
    element.src = url
  }).catch(() => {})
  const parsed = containerDetails(file).then((details) => Object.assign(result, details)).catch(() => {})
  try {
    await withDeadline(1000, Promise.all([loaded, parsed]), "Video metadata").catch(() => {})
    return { ...result, ...browser }
  } finally {
    if (video) {
      video.onloadedmetadata = video.onerror = null
      video.removeAttribute("src")
    }
    if (url) URL.revokeObjectURL(url)
  }
}

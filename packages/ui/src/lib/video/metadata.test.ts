import { expect, jest, test } from "bun:test"
import { formatVideoMetadata, probeVideoMetadata } from "./metadata"

const word = (value: number) => new Uint8Array([value >>> 24, value >>> 16, value >>> 8, value])
const box = (name: string, ...parts: BlobPart[]) => {
  const body = new Blob(parts)
  return new Blob([word(8 + body.size), name, body])
}

function mp4(samples: number, audio: boolean) {
  const handler = (type: string) => box("hdlr", new Uint8Array(8), type)
  const video = box("trak",
    box("tkhd", new Uint8Array(76), word(1008 << 16), word(2244 << 16)),
    box("mdia",
      handler("vide"),
      box("mdhd", new Uint8Array(12), word(90000), word(90000 * 30.2)),
      box("minf", box("stbl", box("stsz", word(0), word(1), word(samples)))),
    ),
  )
  const tracks = audio ? [video, box("trak", box("mdia", handler("soun")))] : [video]
  return new Blob([box("ftyp", "isom"), box("mdat", new Uint8Array(150000)), box("moov", ...tracks)])
}

test("the MP4 probe skips frame data, finds a trailing movie and averages a 90 kHz track", async () => {
  for (const hasAudio of [true, false]) {
    const file = mp4(906, hasAudio)
    const video = await probeVideoMetadata(file)
    expect(video).toEqual({ sizeBytes: file.size, duration: 30.2, width: 1008, height: 2244, fps: 30, hasAudio })
    expect(formatVideoMetadata(video)).toContain(`30.2s, 1008x2244, 30 fps, ${hasAudio ? "audio" : "no audio"}`)
  }
  expect(formatVideoMetadata(await probeVideoMetadata(mp4(90000 * 30.2, false)))).not.toContain("fps")
})

test("WebM reads complete tracks in an unknown-length segment and leaves missing frame timing out", async () => {
  const file = new Blob([new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x80,
    0x18, 0x53, 0x80, 0x67, 0xff,
    0x16, 0x54, 0xae, 0x6b, 0x94,
    0xae, 0x8d, 0x83, 0x81, 1, 0xe0, 0x88, 0xb0, 0x82, 5, 0, 0xba, 0x82, 2, 208,
    0xae, 0x83, 0x83, 0x81, 2,
  ])])
  expect(await probeVideoMetadata(file)).toEqual({ sizeBytes: file.size, width: 1280, height: 720, hasAudio: true })
  expect(await probeVideoMetadata(file.slice(0, -1))).toEqual({ sizeBytes: file.size - 1 })
})

test("corrupt headers and a stalled read still yield the original size without invented media details", async () => {
  const broken = new Blob(["broken"])
  expect(await probeVideoMetadata(broken)).toEqual({ sizeBytes: broken.size })
  jest.useFakeTimers()
  try {
    const stalled = new Blob(["stalled"])
    stalled.slice = () => stalled
    stalled.arrayBuffer = () => new Promise(() => {})
    const result = probeVideoMetadata(stalled)
    jest.advanceTimersByTime(1000)
    expect(await result).toEqual({ sizeBytes: stalled.size })
  } finally {
    jest.useRealTimers()
  }
})

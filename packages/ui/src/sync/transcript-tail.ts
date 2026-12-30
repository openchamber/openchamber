type TranscriptTail = {
  readonly catchUp: () => boolean
  readonly follow: (listener: () => void) => () => void
}

const tails = new Map<string, TranscriptTail>()

export const registerTranscriptTail = (sessionId: string, tail: TranscriptTail): (() => void) => {
  tails.set(sessionId, tail)
  return () => {
    if (tails.get(sessionId) === tail) tails.delete(sessionId)
  }
}

export const catchUpTranscript = (sessionId: string): boolean => tails.get(sessionId)?.catchUp() ?? false

export const followTranscript = (sessionId: string, listener: () => void): (() => void) => tails.get(sessionId)?.follow(listener) ?? (() => {})

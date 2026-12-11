// packages/ui converts HEIC and HEIF attachments to JPEG with heic2any, which decodes in a
// browser (libheif compiled to JS, drawn to a canvas, encoded by toBlob). NSH has neither a
// DOM canvas that encodes nor an API that converts arbitrary image bytes: its image work
// happens at the source, where Picker.pickImages hands HEIC photos over as JPEG already
// (format "compatible"). nsh.json aliases heic2any here, and the conversion rejects.
//
// What the callers then do: sync/attachment-files.ts turns the rejection into
// HeicConversionError, so the draft holds the original file and the agent gets the note
// to convert it with its own tools; lib/opencode/client.ts sends the original file.
//
// A native conversion needs an openchamber-native ext function (ImageIO on Apple
// platforms, ImageDecoder on Android, or libheif in Rust) that takes the bytes and quality
// and returns JPEG bytes; this file then wraps it in heic2any's Blob API.
export const HEIC_CONVERSION_UNAVAILABLE = "HEIC conversion is not available in the NSH app: it has no image encoder for arbitrary bytes";

export class HeicConversionUnavailableError extends Error {
  readonly code = "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";

  constructor() {
    super(HEIC_CONVERSION_UNAVAILABLE);
    this.name = "HeicConversionUnavailableError";
  }
}

type Heic2anyOptions = {
  blob: Blob;
  toType?: string;
  quality?: number;
  gifInterval?: number;
  multiple?: boolean;
};

export default function heic2any(_options: Heic2anyOptions): Promise<Blob | Blob[]> {
  return Promise.reject(new HeicConversionUnavailableError());
}

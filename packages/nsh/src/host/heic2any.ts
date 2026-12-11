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

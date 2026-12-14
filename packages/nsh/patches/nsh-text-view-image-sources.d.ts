import "nsh/base";

declare module "nsh/base" {
  /** A `<source>` of a `<picture>` (`TextViewImage.sources`), its attributes as written. */
  interface TextViewImageSource {
    /** Its candidates (`srcset`). */
    srcset: string;
    /** The media query it is for (`media`). */
    media?: string;
    /** Its MIME type (`type`). */
    type?: string;
    /** The width it takes for its width candidates (`sizes`). */
    sizes?: string;
  }

  interface TextViewImage {
    /** Its candidates for other widths and densities (`<img srcset>`), as written: the app picks one for the screen. Absent on an engine without the patch. */
    srcset?: string;
    /** The width it takes in the layout for `srcset`'s width candidates (`<img sizes>`), as written. */
    sizes?: string;
    /** The `<source>`s of the `<picture>` it is the image of, in order, with `src` and `srcset` the fallback. */
    sources?: TextViewImageSource[];
  }
}

import "nsh/base";

declare module "nsh/base" {
  interface TextViewImageContext {
    /** Which image of the document it is: the `key` its `onImageNear` reports. Absent on an engine without the patch. */
    key?: string;
  }

  /** An image of a `TextView` came near the screen (`onImageNear`). */
  interface TextViewImageNearEvent {
    /** Which image of the document it is (its `renderImage`'s `context.key`). */
    key: string;
    /** The image's source, as the document gives it. */
    src: string;
  }

  interface TextViewProps {
    /** An image the app shows (`renderImage`) came near the screen: its view was made, which a scroll view does within a viewport of what it shows, other views at once; again after a far scroll gave it up. */
    onImageNear?: (event: TextViewImageNearEvent) => void;
  }
}

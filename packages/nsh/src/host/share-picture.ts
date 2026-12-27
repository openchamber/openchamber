import { platform } from "nsh";

type ShareNavigator = {
  userAgent?: string;
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[] }) => Promise<void>;
};

const shareNavigator = (): ShareNavigator => navigator;

export function canSharePictures(): boolean {
  if (platform.os !== "web") return false;
  try {
    return shareNavigator().canShare?.({ files: [new File([], "picture.png", { type: "image/png" })] }) === true;
  } catch {
    return false;
  }
}

export async function sharePicture(file: File): Promise<void> {
  try {
    await shareNavigator().share?.({ files: [file] });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}

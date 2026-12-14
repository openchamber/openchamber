import { platform } from "nsh";

type DownloadAnchor = { href: string; download: string; click(): void; remove(): void };
type DownloadDocument = {
  createElement(tag: "a"): DownloadAnchor;
  body: { appendChild(anchor: DownloadAnchor): void };
};

export function downloadMarkdown(content: string, filename: string): void {
  downloadBrowserFile(filename, new Blob([content], { type: "text/markdown;charset=utf-8" }));
}

export function downloadBrowserFile(filename: string, file: Blob): void {
  if (platform.os !== "web") throw new Error("Browser download is unavailable");
  // SAFETY: the NSH web host runs the app in a browser document; the native document stand-in is never used here.
  const browserDocument = document as unknown as DownloadDocument;
  const anchor = browserDocument.createElement("a");
  const url = URL.createObjectURL(file);
  try {
    anchor.href = url;
    anchor.download = filename;
    browserDocument.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

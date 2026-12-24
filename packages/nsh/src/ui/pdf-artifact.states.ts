import type { OpenedPdf, PdfDocument } from "@/components/views/files/previews/pdfjs";

export type PdfArtifactKind = "pages" | "small-page" | "loading" | "unreadable" | "read-failed" | "viewer";

export type PdfArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  kind: PdfArtifactKind;
  props: { src: string; name: string; sizeBytes: number | null };
};

export const PDF_DOWNLOAD_KEY = "sidebarFilesTree.menu.download";

const LETTER = { width: 612, height: 792 };
const SMALL = { width: 283.5, height: 425.25 };

const fakeDocument = (pages: number, size: { width: number; height: number }): PdfDocument => ({
  numPages: pages,
  getPage: async () => ({
    getViewport: () => size,
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  }),
});

const failure = (name: string, message: string): Error => {
  const error = new Error(message);
  error.name = name;
  return error;
};

const opened = (promise: Promise<PdfDocument>): OpenedPdf => {
  promise.catch(() => {});
  return { promise, destroy: async () => {} };
};

export const openPdfFor = (kind: PdfArtifactKind) => async (): Promise<OpenedPdf> => {
  switch (kind) {
    case "small-page":
      return opened(Promise.resolve(fakeDocument(1, SMALL)));
    case "loading":
      return opened(new Promise<PdfDocument>(() => {}));
    case "unreadable":
      return opened(Promise.reject(failure("InvalidPDFException", "Invalid PDF structure.")));
    case "read-failed":
      return opened(Promise.reject(failure("ResponseException", "Unexpected server response (401).")));
    default:
      return opened(Promise.resolve(fakeDocument(3, LETTER)));
  }
};

const SRC = "about:blank";
const book = { src: SRC, name: "book.pdf", sizeBytes: 2048 };
const longName = {
  src: SRC,
  name: "Квартальний звіт про використання моделей і витрати команди, остаточна версія.pdf",
  sizeBytes: 5_400_000,
};

export const pdfArtifactStates: readonly PdfArtifactState[] = [
  { id: "pdf-artifact-pages", width: 400, height: 480, direction: "ltr", kind: "pages", props: book },
  { id: "pdf-artifact-small-page", width: 400, height: 480, direction: "ltr", kind: "small-page", props: { ...book, sizeBytes: 512 } },
  { id: "pdf-artifact-loading", width: 400, height: 200, direction: "ltr", kind: "loading", props: { ...book, sizeBytes: null } },
  { id: "pdf-artifact-unreadable", width: 400, height: 240, direction: "ltr", kind: "unreadable", props: book },
  { id: "pdf-artifact-read-failed", width: 400, height: 240, direction: "ltr", kind: "read-failed", props: book },
  { id: "pdf-artifact-viewer", width: 400, height: 200, direction: "ltr", kind: "viewer", props: book },
  { id: "pdf-artifact-narrow", width: 240, height: 360, direction: "ltr", kind: "pages", props: longName },
  { id: "pdf-artifact-rtl", width: 400, height: 480, direction: "rtl", kind: "pages", props: longName },
];

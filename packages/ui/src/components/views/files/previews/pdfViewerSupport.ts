// external: #5823 Android WebView and Chrome report no built-in PDF viewer and leave PDF frames empty.
export const hasBuiltInPdfViewer = (): boolean => navigator.pdfViewerEnabled !== false;

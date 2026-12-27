import { getClientPlatform, isIPadDevice } from '@/lib/platform';

const isIosWebKit = (): boolean =>
  getClientPlatform() === 'ios' || isIPadDevice() || /iPhone|iPod/.test(navigator.userAgent);

// external: #5823 Android WebView and Chrome report no built-in PDF viewer and leave PDF frames empty.
// external: #8833 iOS WebKit reports a viewer, but a PDF in a frame stops at its first page.
export const hasBuiltInPdfViewer = (): boolean => navigator.pdfViewerEnabled !== false && !isIosWebKit();

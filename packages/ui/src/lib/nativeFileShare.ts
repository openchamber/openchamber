
type FileSharePlugin = {
  share: (options: { fileName: string; mimeType: string; data: string }) => Promise<void>;
  // Chunked streaming into Downloads: begin once, write each chunk, finish
  // (publish + installer for APKs). Each chunk is bounded, so a whole APK
  // never lives in the JS heap or on the Java heap at once.
  beginDownload?: (options: { fileName: string; mimeType: string }) => Promise<void>;
  writeDownloadChunk?: (options: { data: string }) => Promise<void>;
  finishDownload?: () => Promise<void>;
  abortDownload?: () => Promise<void>;
};

const DOWNLOAD_CHUNK_BYTES = 512 * 1024;

type CapacitorGlobal = {
  getPlatform?: () => string;
  registerPlugin?: (name: string) => FileSharePlugin;
};

let androidPlugin: FileSharePlugin | null = null;

// SAFETY: `window.Capacitor` is injected by the native shell with this shape and
// is absent in every other runtime, which the optional members account for.
const getCapacitor = (): CapacitorGlobal | undefined =>
  (window as typeof window & { Capacitor?: CapacitorGlobal }).Capacitor;

const getAndroidPlugin = (capacitor: CapacitorGlobal): FileSharePlugin | null => {
  if (capacitor.getPlatform?.() !== 'android' || !capacitor.registerPlugin) {
    return null;
  }
  androidPlugin ??= capacitor.registerPlugin('FileShare');
  return androidPlugin;
};

export const readAsBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
};

export const base64ToBytes = (data: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(data);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

export const shareFileFromNativeApp = async (file: File): Promise<void> => {
  const capacitor = getCapacitor();
  const plugin = capacitor ? getAndroidPlugin(capacitor) : null;
  if (plugin) {
    await plugin.share({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      data: await readAsBase64(file),
    });
    return;
  }

  if (!navigator.canShare?.({ files: [file] })) {
    throw new Error('File sharing is unavailable in this mobile runtime');
  }
  await navigator.share({ files: [file] });
};

// An APK shared through the share sheet only ever offers install/share
// targets, never a plain save, so the download button streams it into
// Downloads/OpenChamber and the native side opens the system installer.
// Chunks are bounded: a whole APK at once OOMs both heaps (seen on device).
// Every other file keeps the share sheet.
export const downloadFileFromNativeApp = async (response: Response, fileName: string): Promise<void> => {
  const capacitor = getCapacitor();
  const plugin = capacitor ? getAndroidPlugin(capacitor) : null;
  const mimeType = response.headers.get('content-type') || 'application/octet-stream';
  // Optional members: an older native build has no chunked download yet.
  if (
    plugin
    && /\.apk$/i.test(fileName)
    && typeof plugin.beginDownload === 'function'
    && typeof plugin.writeDownloadChunk === 'function'
    && typeof plugin.finishDownload === 'function'
  ) {
    await plugin.beginDownload({ fileName, mimeType });
    try {
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Download stream is unavailable');
      let pending: Uint8Array[] = [];
      let pendingBytes = 0;
      const flush = async (force: boolean) => {
        if (pendingBytes === 0 || (!force && pendingBytes < DOWNLOAD_CHUNK_BYTES)) return;
        const merged = new Uint8Array(pendingBytes);
        let offset = 0;
        for (const chunk of pending) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        pending = [];
        pendingBytes = 0;
        await plugin.writeDownloadChunk!({ data: await readAsBase64(new Blob([merged])) });
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        pending.push(value);
        pendingBytes += value.byteLength;
        await flush(false);
      }
      await flush(true);
      await plugin.finishDownload();
    } catch (error) {
      await plugin.abortDownload?.().catch(() => {});
      throw error;
    }
    return;
  }

  const blob = await response.blob();
  await shareFileFromNativeApp(new File([blob], fileName, { type: blob.type || 'application/octet-stream' }));
};

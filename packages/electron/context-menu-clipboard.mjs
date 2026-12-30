export const createCopyLinkMenuHook = ({ clipboard, ClipboardItem, onError }) => (defaultActions, properties) => {
  // external: https://github.com/sindresorhus/electron-context-menu/tree/v5.1.0 defaultActions.copyLink returns the existing item, so replace only its handler.
  defaultActions.copyLink().click = async () => {
    try {
      await clipboard.write([
        new ClipboardItem({
          'text/plain': properties.linkURL,
          'electron application/bookmark': {
            title: properties.linkText,
            url: properties.linkURL,
          },
        }),
      ]);
    } catch {
      onError();
    }
  };
  return [];
};

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 2 ** 26;
const REQUEST_TIMEOUT_MS = 15_000;
const PNG_HEADER = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const readJpegSize = (bytes) => {
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return offset + 9 <= bytes.length
        ? { mime: 'image/jpeg', width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
        : null;
    } else if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xda)) {
      return null;
    } else {
      offset += 2 + bytes.readUInt16BE(offset + 2);
    }
  }
  return null;
};

const describeImage = (bytes) => {
  if (bytes.length >= 24 && bytes.subarray(0, 16).equals(PNG_HEADER)) {
    return { mime: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return readJpegSize(bytes);
  }
  return null;
};

const readBody = async (response) => {
  if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    throw new Error('image too large');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error('image too large');
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
};

const readImageBytes = async (url, session) => {
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    if (comma < 0 || !/;base64$/i.test(url.slice(0, comma))) {
      throw new Error('unsupported data URL');
    }
    return Buffer.from(decodeURIComponent(url.slice(comma + 1)), 'base64');
  }
  if (url.startsWith('http:') || url.startsWith('https:')) {
    const response = await session.fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`image request failed with status ${response.status}`);
    }
    return readBody(response);
  }
  throw new Error('unsupported image URL scheme');
};

const isOutOfProcess = (frame, mainFrame) => {
  try {
    for (let current = frame; current; current = current.parent) {
      if (current.processId !== mainFrame.processId) return true;
    }
    return false;
  } catch {
    return false;
  }
};

export const createCopyImageMenuHook = ({ clipboard, ClipboardItem, onError }) => (defaultActions, properties, window) => {
  const contents = window.webContents ?? window;
  // external: https://github.com/electron/electron/issues/45268 copyImageAt only reaches the primary main frame, so an image in another process is copied from its URL.
  if (!isOutOfProcess(properties.frame, contents.mainFrame)) return [];
  defaultActions.copyImage().click = async () => {
    try {
      const { mediaType, hasImageContents, srcURL } = properties;
      if (mediaType !== 'image' || !hasImageContents || !srcURL) {
        throw new Error('image source unavailable');
      }
      const bytes = await readImageBytes(srcURL, contents.session);
      const image = describeImage(bytes);
      if (!image) throw new Error('unsupported image format');
      if (image.width * image.height > MAX_IMAGE_PIXELS) throw new Error('image dimensions too large');
      await clipboard.write([new ClipboardItem({ [image.mime]: new Blob([bytes], { type: image.mime }) })]);
    } catch (error) {
      onError(error);
    }
  };
  return [];
};

export const createClipboardMenuHook = ({ clipboard, ClipboardItem, log }) => {
  const copyLink = createCopyLinkMenuHook({
    clipboard,
    ClipboardItem,
    onError: () => log.warn('[context-menu] Failed to copy link to clipboard'),
  });
  const copyImage = createCopyImageMenuHook({
    clipboard,
    ClipboardItem,
    onError: (error) => log.warn('[context-menu] Failed to copy image to clipboard:', error?.message || error),
  });
  return (...args) => [...copyLink(...args), ...copyImage(...args)];
};

export const contextMenuItems = {
  showSaveImageAs: true,
  showCopyImage: true,
  showCopyLink: true,
  showFileUrlItems: true,
  showPasteAndMatchStyle: true,
};

export function documentDataUrl(bytes: Buffer) {
  if (bytes.length > 30 * 1024 * 1024) {
    throw Object.assign(new Error('This file is too large to compare'), {
      status: 413, statusCode: 413, code: 'file-too-large',
    });
  }
  return bytes.length ? `data:application/octet-stream;base64,${bytes.toString('base64')}` : '';
}

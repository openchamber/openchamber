import type fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import type nodePath from 'node:path';
import type nodeCrypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';

import type { Application, Request } from '../shared/http-contracts.js';

const HOSTED_FONT_ID = /^[a-f0-9]{32}$/;
const hostedFontFormatSchema = z.enum(['woff2', 'woff', 'ttf', 'otf']);
export type HostedFontFormat = z.infer<typeof hostedFontFormatSchema>;

const hostedFontSchema = z.object({
  id: z.string().regex(HOSTED_FONT_ID),
  name: z.string().min(1).max(200),
  family: z.string().min(1).max(100),
  format: hostedFontFormatSchema,
  size: z.number().int().positive(),
  uploadedAt: z.number().int().positive(),
});

export type HostedFont = z.infer<typeof hostedFontSchema>;

const FORMAT_DETAILS = {
  woff2: { mime: 'font/woff2', magic: [0x77, 0x4f, 0x46, 0x32] },
  woff: { mime: 'font/woff', magic: [0x77, 0x4f, 0x46, 0x46] },
  ttf: { mime: 'font/ttf', magic: [0x00, 0x01, 0x00, 0x00] },
  otf: { mime: 'font/otf', magic: [0x4f, 0x54, 0x54, 0x4f] },
} as const satisfies Record<HostedFontFormat, { mime: string; magic: readonly number[] }>;

type HostedFontFs = Pick<typeof fs, 'mkdir' | 'open' | 'readdir' | 'readFile' | 'rename' | 'unlink' | 'writeFile'>;

export interface HostedFontDependencies {
  fsPromises: HostedFontFs;
  path: Pick<typeof nodePath, 'extname' | 'join'>;
  crypto: Pick<typeof nodeCrypto, 'randomBytes'>;
  openchamberDataDir: string;
  now?: () => number;
}

const fileErrorSchema = z.object({ code: z.string().optional() });
const requestHeaderSchema = z.union([z.string(), z.array(z.string())]);

const requestHeader = (req: Request, name: string): string | null => {
  const parsed = requestHeaderSchema.safeParse(req.headers[name]);
  if (!parsed.success) return null;
  return Array.isArray(parsed.data) ? parsed.data[0] ?? null : parsed.data;
};

const decodeUploadName = (req: Request): string | null => {
  const encoded = requestHeader(req, 'x-openchamber-font-name');
  if (!encoded || encoded.length > 600) return null;
  try {
    const name = decodeURIComponent(encoded).trim();
    const unsafeCharacter = [...name].some((character) => {
      const code = character.charCodeAt(0);
      return character === '/' || character === '\\' || code <= 0x1f || code === 0x7f;
    });
    if (!name || name.length > 200 || unsafeCharacter) return null;
    return name;
  } catch {
    return null;
  }
};

const fontFamilyFromName = (name: string, extension: string): string | null => {
  const family = name.slice(0, -extension.length).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return family ? family.slice(0, 100) : null;
};

const hasMagic = (bytes: Buffer, format: HostedFontFormat) => {
  const signatures = format === 'ttf'
    ? [FORMAT_DETAILS.ttf.magic, [0x74, 0x72, 0x75, 0x65] as const]
    : [FORMAT_DETAILS[format].magic];
  return signatures.some((magic) => bytes.length >= magic.length && magic.every((value, index) => bytes[index] === value));
};

const readFontId = (req: Request) => {
  return z.string().regex(HOSTED_FONT_ID).safeParse(req.params.id).data ?? null;
};

class HostedFontUploadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const writeChunk = async (file: FileHandle, chunk: Buffer) => {
  let offset = 0;
  while (offset < chunk.length) {
    const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset, null);
    if (bytesWritten <= 0) throw new Error('Font upload stopped before the chunk was written');
    offset += bytesWritten;
  }
};

const isOctetStream = (req: Request) => requestHeader(req, 'content-type')?.split(';', 1)[0]?.trim().toLowerCase() === 'application/octet-stream';

export const registerHostedFontRoutes = (app: Application, dependencies: HostedFontDependencies) => {
  const { fsPromises, path, crypto, openchamberDataDir, now = Date.now } = dependencies;
  const root = path.join(openchamberDataDir, 'hosted-fonts');
  const metadataPath = (id: string) => path.join(root, `${id}.json`);
  const filePath = (font: Pick<HostedFont, 'id' | 'format'>) => path.join(root, `${font.id}.${font.format}`);

  let mutationQueue = Promise.resolve();
  const mutate = <Value>(operation: () => Promise<Value>) => {
    const result = mutationQueue.then(operation, operation);
    mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  const readMetadata = async (id: string): Promise<HostedFont | null> => {
    try {
      const parsed = hostedFontSchema.safeParse(JSON.parse(await fsPromises.readFile(metadataPath(id), 'utf8')));
      return parsed.success ? parsed.data : null;
    } catch (error) {
      if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  };

  const listFonts = async (): Promise<HostedFont[]> => {
    let names: string[];
    try {
      names = await fsPromises.readdir(root);
    } catch (error) {
      if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return [];
      throw error;
    }
    const ids = names.flatMap((name) => {
      const match = name.match(/^([a-f0-9]{32})\.json$/);
      return match?.[1] ? [match[1]] : [];
    });
    const fonts = (await Promise.all(ids.map(readMetadata))).filter((font): font is HostedFont => font !== null);
    return fonts.sort((left, right) => left.uploadedAt - right.uploadedAt || left.name.localeCompare(right.name));
  };

  app.get('/api/appearance/fonts', async (_req, res) => {
    try {
      return res.json({ fonts: await listFonts() });
    } catch (error) {
      console.warn('Failed to list hosted fonts:', error);
      return res.status(500).json({ error: 'Failed to list hosted fonts' });
    }
  });

  app.post('/api/appearance/fonts', async (req, res) => {
    const name = decodeUploadName(req);
    if (!name) return res.status(400).json({ error: 'A safe font file name is required' });
    const extension = path.extname(name).toLowerCase();
    const parsedFormat = hostedFontFormatSchema.safeParse(extension.slice(1));
    if (!parsedFormat.success) return res.status(400).json({ error: 'Font must be WOFF2, WOFF, TTF or OTF' });
    const family = fontFamilyFromName(name, extension);
    if (!family) return res.status(400).json({ error: 'Font file name must include a family name' });
    if (!isOctetStream(req)) return res.status(415).json({ error: 'Font upload must use application/octet-stream' });

    const id = crypto.randomBytes(16).toString('hex');
    const temporaryFontPath = path.join(root, `.upload-${id}-${crypto.randomBytes(6).toString('hex')}.tmp`);
    let size = 0;
    let aborted = req.aborted;
    const onAborted = () => { aborted = true; };
    req.once('aborted', onAborted);
    try {
      await fsPromises.mkdir(root, { recursive: true });
      const header = Buffer.alloc(4);
      let headerBytes = 0;
      let streamFailure: Error | null = null;
      let file: FileHandle | null = await fsPromises.open(temporaryFontPath, 'wx', 0o600);
      const discardTemporary = async () => {
        if (file) {
          await file.close().catch(() => {});
          file = null;
        }
        await fsPromises.unlink(temporaryFontPath).catch((cleanupError) => {
          if (fileErrorSchema.safeParse(cleanupError).data?.code !== 'ENOENT') throw cleanupError;
        });
      };
      try {
        for await (const value of req) {
          if (aborted || streamFailure) continue;
          const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
          try {
            if (headerBytes < header.length) {
              const take = Math.min(header.length - headerBytes, chunk.length);
              chunk.copy(header, headerBytes, 0, take);
              headerBytes += take;
              if (headerBytes === header.length && !hasMagic(header, parsedFormat.data)) {
                throw new HostedFontUploadError(400, 'Font file contents do not match its extension');
              }
            }
            if (!file) throw new Error('Font upload file is unavailable');
            await writeChunk(file, chunk);
            size += chunk.length;
            if (!Number.isSafeInteger(size)) throw new Error('Font file is too large to record safely');
          } catch (error) {
            streamFailure = error instanceof Error ? error : new Error('Failed to write font upload');
            await discardTemporary();
          }
        }
      } finally {
        if (file) await file.close();
      }
      if (aborted || !req.complete) throw new HostedFontUploadError(400, 'Font upload was interrupted');
      if (streamFailure) throw streamFailure;
      if (size === 0) throw new HostedFontUploadError(400, 'Font file is empty');
      if (headerBytes < header.length || !hasMagic(header, parsedFormat.data)) {
        throw new HostedFontUploadError(400, 'Font file contents do not match its extension');
      }

      const font = await mutate(async () => {
        const metadata: HostedFont = {
          id,
          name,
          family,
          format: parsedFormat.data,
          size,
          uploadedAt: now(),
        };
        const storedFile = filePath(metadata);
        const temporaryMetadata = path.join(root, `.${id}.json.${crypto.randomBytes(6).toString('hex')}.tmp`);
        await fsPromises.rename(temporaryFontPath, storedFile);
        try {
          await fsPromises.writeFile(temporaryMetadata, JSON.stringify(metadata), { flag: 'wx', mode: 0o600 });
          await fsPromises.rename(temporaryMetadata, metadataPath(id));
        } catch (error) {
          await Promise.allSettled([fsPromises.unlink(storedFile), fsPromises.unlink(temporaryMetadata)]);
          throw error;
        }
        return metadata;
      });
      return res.status(201).json({ font });
    } catch (error) {
      await fsPromises.unlink(temporaryFontPath).catch((cleanupError) => {
        if (fileErrorSchema.safeParse(cleanupError).data?.code !== 'ENOENT') console.warn('Failed to clean up hosted font upload:', cleanupError);
      });
      if (aborted) return;
      req.resume();
      if (error instanceof HostedFontUploadError) return res.status(error.status).json({ error: error.message });
      console.warn('Failed to store hosted font:', error);
      return res.status(500).json({ error: 'Failed to store hosted font' });
    } finally {
      req.off('aborted', onAborted);
    }
  });

  app.get('/api/appearance/fonts/:id/file', async (req, res) => {
    const id = readFontId(req);
    if (!id) return res.status(400).json({ error: 'Invalid hosted font ID' });
    try {
      const font = await readMetadata(id);
      if (!font) return res.status(404).json({ error: 'Hosted font not found' });
      let file: FileHandle;
      try {
        file = await fsPromises.open(filePath(font), 'r');
      } catch (error) {
        if (fileErrorSchema.safeParse(error).data?.code === 'ENOENT') return res.status(404).json({ error: 'Hosted font not found' });
        throw error;
      }
      const header = Buffer.alloc(4);
      let size: number;
      try {
        const [{ bytesRead }, stat] = await Promise.all([file.read(header, 0, header.length, 0), file.stat()]);
        size = stat.size;
        if (bytesRead < header.length || size <= 0 || !hasMagic(header, font.format)) {
          await file.close();
          return res.status(404).json({ error: 'Hosted font not found' });
        }
      } catch (error) {
        await file.close().catch(() => {});
        throw error;
      }
      res.setHeader('Content-Type', FORMAT_DETAILS[font.format].mime);
      res.setHeader('Content-Length', String(size));
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const stream = file.createReadStream({ start: 0, autoClose: true });
      try {
        await pipeline(stream, res);
        return;
      } catch (error) {
        if (!res.headersSent) throw error;
        res.destroy();
        return;
      }
    } catch (error) {
      console.warn('Failed to read hosted font:', error);
      return res.status(500).json({ error: 'Failed to read hosted font' });
    }
  });

  app.delete('/api/appearance/fonts/:id', async (req, res) => {
    const id = readFontId(req);
    if (!id) return res.status(400).json({ error: 'Invalid hosted font ID' });
    try {
      const removed = await mutate(async () => {
        const font = await readMetadata(id);
        if (!font) return false;
        await fsPromises.unlink(metadataPath(id)).catch((error) => {
          if (fileErrorSchema.safeParse(error).data?.code !== 'ENOENT') throw error;
        });
        await fsPromises.unlink(filePath(font)).catch((error) => {
          if (fileErrorSchema.safeParse(error).data?.code !== 'ENOENT') throw error;
        });
        return true;
      });
      return res.json({ removed });
    } catch (error) {
      console.warn('Failed to delete hosted font:', error);
      return res.status(500).json({ error: 'Failed to delete hosted font' });
    }
  });
};

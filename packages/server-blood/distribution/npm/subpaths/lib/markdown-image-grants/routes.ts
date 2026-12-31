import express from 'express';
import { binding } from '../../native.js';
import { mintOutsideFileGrant } from '../fs/outside-file-grants.js';
import { generatedImagePaths } from '../openchamber-control/generate-image.js';
import { fitRenderPageImages, renderPageImageSources } from '../openchamber-control/render-page.js';
import { capturedScreenshotPaths } from '../openchamber-control/screenshots.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { asNonEmptyString, hasProperties, isRecord, isString } from '../shared/guards.js';
import { inspectLocalImage, type LocalImageInspection } from './inspect-image.js';
import type { PageImageInspection } from '../../../contracts/lib/openchamber-control/render-page.js';
import type { JsonObject, JsonValue } from '../../../contracts/lib/shared/json-values.js';
import type * as API from '../../../contracts/lib/markdown-image-grants/routes.js';
export type { MarkdownImageGrantDependencies } from '../../../contracts/lib/markdown-image-grants/routes.js';

type Maybe = JsonValue | undefined;
type Lookup = Pick<API.MarkdownImageGrantDependencies, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'>;
type Inspection = LocalImageInspection | PageImageInspection;
const markdownImages = binding<(texts: string[]) => Set<string>>('markdown.images');
const savedPaths = binding<(source: Maybe, text: string) => Set<string> | null>('markdown.saved');
const isObject = (value: Maybe): value is JsonObject => isRecord(value);
const objectOf = (value: Maybe): JsonObject => isObject(value) ? value : {};
const listOf = (value: Maybe): JsonObject[] => Array.isArray(value) ? value.filter(isObject) : [];
const resultPaths = new Map([
  ['openchamber_image', generatedImagePaths], ['openchamber_web', capturedScreenshotPaths], ['execute', capturedScreenshotPaths],
]);
function partsOf({ content, text }: JsonObject) {
  if (Array.isArray(content)) return listOf(content);
  return isString(text) ? [{ type: 'text', text }] : [];
}
const textsOf = (rows: JsonObject[]) => rows.flatMap(({ type, text }) => type === 'text' && isString(text) ? [text] : []);
const nestedCalls = (part: JsonObject) => listOf(objectOf(objectOf(part.state).metadata).toolCalls).flatMap((row): JsonObject[] => {
  const { tool: name, input, status } = row;
  const { openchamberCallID, openchamber } = objectOf(row.metadata);
  const id = asNonEmptyString(openchamberCallID);
  if (!id) return [];
  if (name === 'openchamber_render' && isObject(input)) return [{ type: 'tool', id, name, state: { input } }];
  const result = objectOf(openchamber);
  if (name !== 'openchamber_image' || status !== 'completed' || result.action !== 'image.generate' || result.ok !== true) return [];
  const text = JSON.stringify({ ...result, data: { images: result.images } });
  return [{ type: 'tool', id, name, state: { status: 'completed', content: [{ type: 'text', text }] } }];
});
const toolParts = (message: JsonObject) => partsOf(message).filter(({ type }) => type === 'tool')
  .flatMap(part => part.name === 'execute' ? [part, ...nestedCalls(part)] : [part]);
function spilledHtml({ action }: JsonObject) {
  if (!isString(action) || !action.trim().startsWith('{')) return undefined;
  try {
    const { parameters, html } = objectOf(JSON.parse(action));
    return isObject(parameters) && Object.hasOwn(parameters, 'html') ? parameters.html : html;
  } catch { return undefined; }
}
function pagesOf(message: JsonObject) {
  const pages = new Map<Maybe, string>();
  for (const { name, id, state } of toolParts(message)) {
    if (name !== 'openchamber_render') continue;
    const input = objectOf(objectOf(state).input);
    const html = [objectOf(input.parameters).html, input.html, spilledHtml(input)].find(isString);
    if (html !== undefined) pages.set(id, html);
  }
  return pages;
}
function decode(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}
function comparable(value: string) {
  const text = /^file:\/\//i.test(value) ? URL.parse(value)?.pathname ?? '' : value;
  return decode(text).replace(/\\/g, '/').replace(/^\/(?=[A-Za-z]:\/)/, '');
}
const resultImages = (message: JsonObject) => new Set(toolParts(message).flatMap(({ name, state }) => {
  const read = isString(name) ? resultPaths.get(name) : undefined;
  const { status, content } = objectOf(state);
  return read && status === 'completed' ? textsOf(listOf(content)).flatMap(text => [...read(text)]).map(comparable) : [];
}));
function savedMedia({ type, text, metadata }: JsonObject) {
  const { state, source } = objectOf(metadata);
  return type === 'synthetic' && state === 'completed' && isString(text) ? savedPaths(source, text) : null;
}
async function readMessage(sessionId: string, messageId: string, directory: string, { buildOpenCodeUrl, getOpenCodeAuthHeaders }: Lookup) {
  const url = new URL(buildOpenCodeUrl(`/api/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageId)}`, ''));
  url.searchParams.set('directory', directory);
  const headers = { accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders() };
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`OpenCode returned ${response.status}`);
  const body: JsonValue = await response.json().catch(() => null);
  const message = unwrapOpenCodeResponse(body);
  return isObject(message) && isString(message.id) ? message : null;
}
export const registerMarkdownImageGrantRoutes: typeof API.registerMarkdownImageGrantRoutes = (app, dependencies) => {
  const { fsPromises, path, crypto, validateDirectoryPath } = dependencies;
  const failed: LocalImageInspection = { status: 'error' };
  async function checker(message: JsonObject, saved: Set<string> | null, callId: string | null, directory: string) {
    const inspect = (source: string) => inspectLocalImage({ source, directory, fsPromises, path }).catch(() => failed);
    if (saved) return async (source: string): Promise<Inspection> => saved.has(source) ? inspect(encodeURIComponent(source)) : failed;
    if (callId) {
      const html = pagesOf(message).get(callId);
      if (html === undefined) return null;
      const { images } = await fitRenderPageImages(html, inspect);
      const checked = new Map(images.map(image => [image.source, image]));
      return async (source: string): Promise<Inspection> => checked.get(source) ?? failed;
    }
    const pages = [...pagesOf(message).values()].flatMap(html => [...renderPageImageSources(html)]);
    const referenced = new Set([...markdownImages(textsOf(partsOf(message))), ...pages].map(decode));
    const generated = resultImages(message);
    return async (source: string): Promise<Inspection> => referenced.has(decode(source)) || generated.has(comparable(source)) ? inspect(source) : failed;
  }
  async function grant(source: string, inspected: Inspection) {
    if (inspected.status !== 'ready') return { source, status: inspected.status };
    const minted = inspected.outsideWorkspace ? await mintOutsideFileGrant(inspected.path, { fsPromises, crypto }) : null;
    return { source, status: 'ready', path: inspected.path, outsideFileGrant: minted?.outsideFileGrant, expiresAt: minted?.expiresAt };
  }
  app.post('/api/openchamber/sessions/:sessionId/markdown-image-grants', express.json({ limit: '256kb' }), async (req, res) => {
    const body = isRecord(req.body) ? req.body : undefined;
    const sessionId = asNonEmptyString(req.params.sessionId);
    const messageId = asNonEmptyString(body?.messageId);
    const callId = asNonEmptyString(body?.callId);
    const sources = new Set(Array.isArray(body?.sources) ? body.sources.map(asNonEmptyString).filter(source => source !== null) : []);
    if (!sessionId || !messageId || !sources.size) return res.status(400).json({ error: 'sessionId, messageId, and sources are required' });
    const validated = await validateDirectoryPath(asNonEmptyString(body?.directory) ?? '');
    if (!validated.ok) return res.status(400).json({ error: validated.error || 'Invalid directory' });
    try {
      const message = await readMessage(sessionId, messageId, validated.directory, dependencies);
      const saved = message && !callId ? savedMedia(message) : null;
      if (!message || message.id !== messageId || (message.type !== 'assistant' && !saved)) return res.status(404).json({ error: 'Assistant message not found' });
      const check = await checker(message, saved, callId, validated.directory);
      if (!check) return res.status(404).json({ error: 'Page not found' });
      const results = [];
      for (const source of sources) results.push(await check(source).then(found => grant(source, found)).catch(() => ({ source, status: 'error' })));
      return res.json({ results });
    } catch (error) {
      console.warn('[MarkdownImageGrants] failed to prepare images:', (hasProperties(error) && error.message) || error);
      return res.status(503).json({ error: 'Failed to prepare session images' });
    }
  });
};

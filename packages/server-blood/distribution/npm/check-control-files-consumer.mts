import fs from 'node:fs/promises';
import { createFileOpenRequester } from '@openchamber/web/server/lib/openchamber-control/file-open.js';
import { createImageGenerationAction, generatedImagePaths, type GeneratedImages, type ImageGenerationDependencies } from '@openchamber/web/server/lib/openchamber-control/generate-image.js';
import { prepareHandoff } from '@openchamber/web/server/lib/openchamber-control/handoff.js';
import { capturedScreenshotPaths, screenshotSlug, writeScreenshot } from '@openchamber/web/server/lib/openchamber-control/screenshots.js';
import { extractTextMessages, type TextMessage } from '@openchamber/web/server/lib/openchamber-control/session-text-messages.js';

declare const getClient: ImageGenerationDependencies['getClient'];
const opened: { path: string; size: number; opened: boolean } = await createFileOpenRequester({ emit: ({ path }) => path.length }).request({ path: 'a' });
const make = createImageGenerationAction({ getClient, readSettings: async () => null, fsPromises: fs, catalogRetryDelaysMs: [1] as const });
const made: GeneratedImages = await make({ prompt: 'x' }, { directory: '/repo', signal: new AbortController().signal });
const shot: { path: string; absolutePath: string } = await writeScreenshot({ directory: '/repo', base64: '', now: new Date() });
const texts: TextMessage[] = extractTextMessages([{ id: 'a', type: 'user', time: { created: 1 } }], 'user');
const paths: string[] = [...generatedImagePaths('{}'), ...capturedScreenshotPaths('{}'), screenshotSlug(1)];
const teamRules: string | undefined = prepareHandoff('squad.create', { squad: {} }, true).teamRules;
// @ts-expect-error a requester needs an emitter
createFileOpenRequester({});
void [opened, made, shot, texts, paths, teamRules];

import fs from 'node:fs/promises';
import { createFileOpenRequester, type FileOpenDependencies, type FileOpenRequest } from '@openchamber/web/server/lib/openchamber-control/file-open.js';
import { GENERATED_IMAGE_DIRECTORY, createImageGenerationAction, generatedImagePaths, type GeneratedImages, type ImageGenerationDependencies,
  type ImageSettings } from '@openchamber/web/server/lib/openchamber-control/generate-image.js';
import { SCREENSHOT_DIRECTORY, capturedScreenshotPaths, screenshotSlug, writeScreenshot, type ScreenshotRequest } from '@openchamber/web/server/lib/openchamber-control/screenshots.js';

declare const getClient: ImageGenerationDependencies['getClient'];
const dependencies: FileOpenDependencies = { emit: ({ path, directory, sessionId }) => [path, directory ?? '', sessionId ?? ''].length, stat: file => fs.stat(file) };
const request: FileOpenRequest = { path: null, directory: '/repo' };
const opened: { path: string; size: number; opened: boolean } = await createFileOpenRequester(dependencies).request(request);
const settings: ImageSettings = { agentImageToolEnabled: true, agentImageModel: 'p/m' };
const generate = createImageGenerationAction({ getClient, readSettings: async () => settings, fsPromises: fs, now: () => new Date(), catalogRetryDelaysMs: [1] as const });
const made: GeneratedImages = await generate({ prompt: 'x' }, { directory: '/repo', signal: new AbortController().signal });
const spent: number | undefined = made.tokens?.input;
const capture: ScreenshotRequest = { directory: '/repo', base64: '', label: 1, fs: { mkdir: fs.mkdir, writeFile: fs.writeFile } };
const shot: { path: string; absolutePath: string } = await writeScreenshot(capture);
const paths: string[] = [...generatedImagePaths('{}'), ...capturedScreenshotPaths('{}'), screenshotSlug(null), SCREENSHOT_DIRECTORY, GENERATED_IMAGE_DIRECTORY];
// @ts-expect-error a requester needs an emitter
createFileOpenRequester({});
// @ts-expect-error the emitter reports how many windows took the request
createFileOpenRequester({ emit: () => {} });
// @ts-expect-error reading settings is asynchronous
createImageGenerationAction({ getClient, readSettings: () => settings, fsPromises: fs });
// @ts-expect-error an image has to be named
await writeScreenshot({ directory: '/repo' });
void [opened, made, spent, shot, paths];

import { createWebFilesAPI } from './files';
import { createWebAPIs as createWebRuntimeAPIs, type WebAPIsOptions } from './runtime';

export const createWebAPIs = (options: WebAPIsOptions = {}) => createWebRuntimeAPIs(options, createWebFilesAPI);

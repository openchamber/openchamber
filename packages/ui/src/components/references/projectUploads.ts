import * as React from 'react';

import { isBareVideoUrl, isVideoSource } from '@/components/chat/markdown/markdownVideo';
import type { RepositoryReference } from '@/lib/api/types';
import { runtimeAssetsNeedFetch } from '@/lib/runtime-asset';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { acquireRuntimeUrlAuthToken, refreshRuntimeUrlAuthToken } from '@/lib/runtime-auth';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import type { SourceControlReadContext } from '@/lib/source-control/types';

import { useReferenceReadContext } from './referenceSources';
import { joinProjectPath } from '@/lib/source-control/projectPath';

const UPLOAD_PATH = String.raw`\/uploads\/[0-9a-f]{32}\/[^\s)"'<>]+`;
const MEDIA_UPLOAD_RE = new RegExp(String.raw`(!\[[^\]]*\]\(\s*<?|\bsrc=["'])(${UPLOAD_PATH})`, 'g');
const LINKED_UPLOAD_RE = new RegExp(String.raw`(\]\(\s*<?|\bhref=["'])(${UPLOAD_PATH})`, 'g');
const ABSOLUTE_MEDIA_RE = /(!\[[^\]]*\]\(\s*<?|<(?:img|video|source)\b[^>]*?\ssrc=["'])(https:\/\/[^\s)"'<>]+)/gi;
const BARE_CLIP_RE = /^(https:\/\/[^\s<>"']+)$/gim;
const CODE_RE = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\2[^\n]*(?=\n|$)|$)|`+[^`\n]*`+/g;

const GITHUB_COM = 'github.com';
const RAW_GITHUB_COM = 'raw.githubusercontent.com';

const SERVED_IMAGE_EXTENSION_RE = /\.(?:png|jpe?g|gif|webp|avif)$/i;

type ProjectUploadUrls = {
    media: (path: string) => string;
    link: (path: string) => string;
    absolute?: (url: URL) => string | null;
};

const hostOf = (instance: string): string => instance.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();

const mediaFilename = (url: URL): string => {
    const encoded = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
    try {
        return decodeURIComponent(encoded) || 'image';
    } catch {
        return encoded || 'image';
    }
};

const base64Url = (value: string): string => {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const sameName = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

const gitHubMediaPath = (url: URL, instance: string, project: RepositoryReference['sourceRepo']): string | null => {
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
    const host = hostOf(instance);
    const urlHost = url.hostname.toLowerCase();
    const ownFile = (owner: string | undefined, repo: string | undefined) => Boolean(owner && repo
        && sameName(owner, project.owner) && sameName(repo, project.repo)
        && (SERVED_IMAGE_EXTENSION_RE.test(url.pathname) || (runtimeAssetsNeedFetch() && isVideoSource(url.pathname))));
    const attachment = /^\/user-attachments\/assets\/[\w-]+\/?$/.test(url.pathname);
    const blob = /^\/([^/]+)\/([^/]+)\/(blob|raw)\/.+$/.exec(url.pathname);
    const repositoryFile = Boolean(blob && (blob[3] === 'raw' || url.searchParams.get('raw') === 'true') && ownFile(blob[1], blob[2]));
    const rawFile = /^\/([^/]+)\/([^/]+)\/.+$/.exec(url.pathname);
    const supported = (urlHost === (host === GITHUB_COM ? GITHUB_COM : host) && (attachment || repositoryFile))
        || (host === GITHUB_COM && urlHost === RAW_GITHUB_COM && Boolean(rawFile) && ownFile(rawFile?.[1], rawFile?.[2]));
    if (!supported) return null;
    return `/uploads/${base64Url(url.toString())}/${encodeURIComponent(mediaFilename(url))}`;
};

const UPLOAD_PREFIX_RE = /^\/uploads\/([0-9a-f]{32})\//;

const isSafeUploadPath = (path: string): boolean => {
    const match = UPLOAD_PREFIX_RE.exec(path);
    if (!match) return false;
    try {
        const parsed = new URL(path, 'http://openchamber.local');
        if (parsed.origin !== 'http://openchamber.local') return false;
        const prefix = `/uploads/${match[1]}/`;
        return parsed.pathname.startsWith(prefix) && parsed.pathname.length > prefix.length;
    } catch {
        return false;
    }
};

export const rewriteProjectUploads = (markdown: string, urls: ProjectUploadUrls): string => {
    const rewrite = (text: string) => {
        const absolute = urls.absolute;
        if (!absolute) {
            return text
                .replace(MEDIA_UPLOAD_RE, (match, lead: string, path: string) => (isSafeUploadPath(path) ? `${lead}${urls.media(path)}` : match))
                .replace(LINKED_UPLOAD_RE, (match, lead: string, path: string) => (isSafeUploadPath(path) ? `${lead}${urls.link(path)}` : match));
        }
        const uploadPath = (source: string) => {
            try {
                return absolute(new URL(source));
            } catch {
                return null;
            }
        };
        const media = text.replace(ABSOLUTE_MEDIA_RE, (match, lead: string, source: string) => {
            const path = uploadPath(source);
            return path ? `${lead}${urls.media(path)}` : match;
        });
        if (!runtimeAssetsNeedFetch()) return media;
        return media.replace(BARE_CLIP_RE, (source: string) => {
            const path = isBareVideoUrl(source) && uploadPath(source);
            return path ? `<video src="${urls.media(path)}"></video>` : source;
        });
    };
    let result = '';
    let last = 0;
    for (const code of markdown.matchAll(CODE_RE)) {
        result += rewrite(markdown.slice(last, code.index)) + code[0];
        last = code.index + code[0].length;
    }
    return result + rewrite(markdown.slice(last));
};

export const uploadUrls = (
    context: SourceControlReadContext,
    project: RepositoryReference['sourceRepo'],
    absoluteProjectUploads = false,
): ProjectUploadUrls => {
    const link = (path: string) => new URL(`${joinProjectPath(project.owner, project.repo)}${path}`, `${context.instance.replace(/\/+$/, '')}/`).toString();
    const route = (path: string) => `/api/source-control/${encodeURIComponent(context.provider)}${path}`;
    const query = {
        instance: context.instance,
        directory: context.directory,
        repositoryId: context.repositoryId,
        accountId: context.accountId,
        bindingRevision: context.bindingRevision,
        primaryRemote: context.primaryRemote,
        linked: context.linked ? '1' : undefined,
        owner: project.owner,
        repo: project.repo,
    };
    return {
        media: (path) => {
            if (runtimeAssetsNeedFetch()) {
                const asset = new URL(route(path), 'http://openchamber.local');
                for (const [key, value] of Object.entries(query)) {
                    if (value !== undefined) asset.searchParams.set(key, String(value));
                }
                return `${asset.pathname}${asset.search}`;
            }
            return new URL(getRuntimeUrlResolver().authenticatedAsset(route(path), query), window.location.href).toString();
        },
        link,
        absolute: absoluteProjectUploads ? (url) => gitHubMediaPath(url, context.instance, project) : undefined,
    };
};

export function useProjectUploadRewrite(directory: string | null, reference: RepositoryReference | null): ((markdown: string) => string) | null {
    const provider = useSourceControlProvider(reference?.provider);
    const uploads = provider.features.projectUploads;
    const absoluteUploads = provider.features.absoluteProjectUploads;
    const context = useReferenceReadContext(uploads ? directory : null, reference?.linked ? reference.url : null);
    const resolver = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeUrlResolver, getRuntimeUrlResolver);
    const needsFetch = runtimeAssetsNeedFetch();
    const [checkedResolver, setCheckedResolver] = React.useState<typeof resolver>();
    React.useEffect(() => {
        if (!uploads || needsFetch) return undefined;
        let live = true;
        const release = acquireRuntimeUrlAuthToken();
        void refreshRuntimeUrlAuthToken().catch(() => undefined).finally(() => {
            if (live) setCheckedResolver(resolver);
        });
        return () => {
            live = false;
            release();
        };
    }, [uploads, needsFetch, resolver]);
    const project = reference?.sourceRepo;
    return React.useMemo(() => {
        if (!uploads || !project || !context || context === 'missing' || context.provider !== reference?.provider || (!needsFetch && checkedResolver !== resolver)) return null;
        const urls = uploadUrls(context, project, absoluteUploads);
        return (markdown: string) => rewriteProjectUploads(markdown, urls);
    }, [absoluteUploads, context, project, reference?.provider, checkedResolver, resolver, needsFetch, uploads]);
}

export const ReferenceMarkdownRewriteContext = React.createContext<((markdown: string) => string) | null>(null);

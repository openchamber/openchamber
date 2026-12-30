import { base64UrlDecode } from '@/lib/connectionPayload';
import { joinProjectPath } from '@/lib/source-control/projectPath';

const UPLOAD_ROUTE_RE = /^\/api\/source-control\/[\w-]+(\/uploads\/([A-Za-z0-9_-]{16,})\/[^\\/?#\s]+)\?(.+)$/i;
const PROJECT_SECRET_RE = /^[0-9a-f]{32}$/;

export const projectUploadHostUrl = (route: string): string | null => {
    const [, path, secret, search] = UPLOAD_ROUTE_RE.exec(route) ?? [];
    if (!path || !secret) return null;
    try {
        let url: URL;
        if (PROJECT_SECRET_RE.test(secret)) {
            const query = new URLSearchParams(search);
            const instance = query.get('instance');
            const repo = query.get('repo');
            if (!instance || !repo) return null;
            url = new URL(`${joinProjectPath(query.get('owner') ?? '', repo)}${path}`, `${instance.replace(/\/+$/, '')}/`);
        } else {
            url = new URL(base64UrlDecode(secret) ?? '');
        }
        return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.toString() : null;
    } catch {
        return null;
    }
};

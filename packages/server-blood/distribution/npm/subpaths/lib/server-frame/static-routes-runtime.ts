import { headlessPage } from '../../headless-page.js';
import { binding } from '../../native.js';
import { registerPwaManifestRoute } from '../appearance/pwa-manifest-routes.js';
import { isRecord } from '../shared/object-guards.js';
import { webPackagePaths } from '../web-package-paths.js';
import type { Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/server-frame/static-routes-runtime.js';
export type { StaticRoutesDependencies } from '../../../contracts/lib/server-frame/static-routes-runtime.js';

const documentName = binding<(root: string, requested: string, path: API.StaticRoutesDependencies['path']) => string | null>('npmFrame.document');
const missing = new Set<unknown>(['ENOENT', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG']);
const PAGE = /^(?!\/api|\/linear|.*\.(js|css|svg|png|jpg|jpeg|gif|ico|woff|woff2|ttf|eot|map)).*$/;
const HEADLESS_PAGE = /^(?!\/api|\/auth|\/health|\/linear|.*\.(js|css|svg|png|jpg|jpeg|gif|ico|woff|woff2|ttf|eot|map)).*$/;

export const createStaticRoutesRuntime: typeof API.createStaticRoutesRuntime = ({ fs, path, process, express, ...manifest }) => ({
  registerStaticRoutes(app) {
    const configured = process.env.OPENCHAMBER_DIST_DIR?.trim();
    const root = configured ? path.resolve(configured) : webPackagePaths.dist;
    if (!fs.existsSync(root)) {
      console.warn(`Warning: ${root} not found, static files will not be served`);
      app.get(PAGE, (_req, res) => { res.status(404).send('Static files not found. Please build the application first.'); });
      return;
    }
    console.log(`Serving static files from ${root}`);
    const assets = path.join(root, 'assets') + path.sep;
    async function sendDocument(res: Response, name: string) {
      let body: Buffer;
      try {
        body = await fs.promises.readFile(path.join(root, name));
      } catch (error) {
        if (isRecord(error) && missing.has(error.code)) return false;
        throw error;
      }
      res.set('Cache-Control', 'no-cache');
      res.type('html').send(body);
      return true;
    }
    app.get(/^\/.*$/, async (req, res, next) => {
      const name = documentName(root, req.path, path);
      if (!name || !await sendDocument(res, name)) next();
    });
    app.use(express.static(root, {
      index: false,
      setHeaders(res, file) {
        if (file.endsWith(`${path.sep}sw.js`)) res.setHeader('Cache-Control', 'no-store');
        else if (file.startsWith(assets)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    registerPwaManifestRoute(app, manifest);
    app.get(PAGE, async (_req, res, next) => { if (!await sendDocument(res, 'index.html')) next(); });
  },
  registerApiOnlyFallbackRoutes(app) {
    app.get(HEADLESS_PAGE, (_req, res) => {
      res.status(200).format({
        html: () => { res.send(headlessPage); },
        json: () => { res.json({ ok: true, mode: 'api-only', message: 'OpenChamber is running in API-only mode' }); },
        default: () => { res.type('text/plain').send('OpenChamber is running in API-only mode'); },
      });
    });
  },
});

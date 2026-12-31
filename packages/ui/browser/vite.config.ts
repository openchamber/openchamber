import { defineConfig, type ProxyOptions } from 'vite';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, realpathSync } from 'node:fs';
import { VitePWA } from 'vite-plugin-pwa';
import { cacheReactBabel } from './vite-react-babel-cache';
import { SHARE_DOCUMENT_FILE, shareDocumentPlugin } from './vite-share-document';
import { localeSlicesPlugins } from './vite-locale-slices';
import { oneByteChunksPlugin } from './vite-one-byte-chunks';
import { preloadAppGraph } from './vite-preload-app-graph';
import { PRODUCTION_ACCOUNT_API_URL, resolveAccountApiUrl, resolveAccountRelayUrl } from './vite-account-endpoint';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
const pwaDevEnabled = process.env.OPENCHAMBER_DISABLE_PWA_DEV !== '1';
const reactScanToggle = (process.env.VITE_ENABLE_REACT_SCAN ?? '').toLowerCase();
const enableReactScan = reactScanToggle === '1' || reactScanToggle === 'true' || reactScanToggle === 'on' || reactScanToggle === 'yes';
const themeDirectory = path.resolve(__dirname, '../src/lib/theme/themes');
const accountApiUrl = resolveAccountApiUrl(process.env);
const accountRelayUrl = accountApiUrl && resolveAccountRelayUrl(accountApiUrl, process.env);

const reactCompiler = {};
const GB = 2 ** 30;
const buildWorkers = () => Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2), Math.floor(os.totalmem() / (8 * GB))));
const babelWorkers = (command: 'build' | 'serve') => Number(process.env.OPENCHAMBER_BABEL_WORKERS) || (command === 'build' ? buildWorkers() : 0);
const reactCompilerPlugin = (command: 'build' | 'serve') => cacheReactBabel(
  babel({ presets: [reactCompilerPreset(reactCompiler)], parallel: babelWorkers(command) || undefined }),
  {
    directory: process.env.OPENCHAMBER_BABEL_CACHE_DIR || path.join(os.homedir(), '.cache', 'openchamber', 'react-babel'),
    root: realpathSync(path.resolve(__dirname, '../../..')),
    setup: reactCompiler,
  },
);
const browserTarget = ['chrome107', 'edge107', 'firefox104', 'safari16'];

const aliases = [
  { find: '@openchamber/sdk/schemas', replacement: path.resolve(__dirname, '../../sdk/src/schemas.ts') },
  { find: '@openchamber/sdk', replacement: path.resolve(__dirname, '../../sdk/src/index.ts') },
  { find: '@openchamber/ui', replacement: path.resolve(__dirname, '../src') },
  { find: '@web', replacement: path.resolve(__dirname, './src') },
  { find: '@', replacement: path.resolve(__dirname, '../src') },
];

const themeJsonHmrPlugin = () => ({
  name: 'openchamber-theme-json-hmr',
  handleHotUpdate({ file, server }: { file: string; server: { ws: { send: (payload: unknown) => void } } }) {
    if (!file.startsWith(`${themeDirectory}${path.sep}`) || path.extname(file) !== '.json') {
      return;
    }

    try {
      server.ws.send({
        type: 'custom',
        event: 'openchamber:theme-updated',
        data: JSON.parse(readFileSync(file, 'utf-8')),
      });
      return [];
    } catch {
      return [];
    }
  },
});

const apiOrigin = `http://127.0.0.1:${process.env.OPENCHAMBER_PORT || 3001}`;
const devProxyOrigins = (process.env.OPENCHAMBER_DEV_PROXY_ORIGINS ?? '').split(',').filter(Boolean);
const pageOrigin: ProxyOptions = devProxyOrigins.length === 0 ? {} : {
  configure(proxy) {
    proxy.on('proxyReq', (upstream, request) => {
      if (devProxyOrigins.includes(request.headers.origin ?? '')) upstream.setHeader('Origin', apiOrigin);
    });
    proxy.on('proxyReqWs', (upstream, request) => {
      if (devProxyOrigins.includes(request.headers.origin ?? '')) upstream.setHeader('Origin', apiOrigin);
    });
  },
};

export default defineConfig(({ command }) => ({
  root: path.resolve(__dirname, '.'),
  cacheDir: process.env.OPENCHAMBER_VITE_CACHE_DIR || undefined,
  plugins: [
    react(),
    reactCompilerPlugin(command),
    {
      name: 'inject-react-scan-script',
      transformIndexHtml() {
        if (!enableReactScan) {
          return;
        }
        return [
          {
            tag: 'script',
            attrs: {
              crossorigin: 'anonymous',
              src: '//unpkg.com/react-scan/dist/auto.global.js',
            },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
    themeJsonHmrPlugin(),
    ...localeSlicesPlugins(),
    oneByteChunksPlugin(),
    preloadAppGraph({
      appModules: [
        path.resolve(__dirname, '../src/main.tsx'),
        path.resolve(__dirname, '../src/components/chat/MarkdownRendererImpl.tsx'),
      ],
      document: 'index.html',
      protocols: ['openchamber-ui:'],
    }),
    shareDocumentPlugin({
      uiSource: path.resolve(__dirname, '../src'),
      aliases,
      react: () => [react(), reactCompilerPlugin(command)],
      target: browserTarget,
    }),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf,otf,eot,wasm}'],
        globIgnores: [SHARE_DOCUMENT_FILE],
        rollupFormat: 'iife',
        injectionPoint: undefined,
      },
      devOptions: {
        enabled: pwaDevEnabled,
        type: 'module',
      },
    }),
  ],
  resolve: {
    alias: aliases,
  },
  worker: {
    format: 'es',
  },
  define: {
    'process.env': {},
    global: 'globalThis',
    __APP_VERSION__: JSON.stringify(packageJson.version),
    'import.meta.env.OPENCHAMBER_ACCOUNT_API_URL': JSON.stringify(accountApiUrl ?? ''),
    'import.meta.env.OPENCHAMBER_ACCOUNT_RELAY_URL': JSON.stringify(accountRelayUrl ?? ''),
    'import.meta.env.OPENCHAMBER_ACCOUNT_PRODUCTION_API_URL': JSON.stringify(PRODUCTION_ACCOUNT_API_URL),
  },
  optimizeDeps: {
    include: ['@opencode/client'],
  },
  server: {
    port: 5173,
    proxy: {
      '/auth': {
        ...pageOrigin,
        target: apiOrigin,
        changeOrigin: true,
      },
      '/health': {
        ...pageOrigin,
        target: apiOrigin,
        changeOrigin: true,
      },
      '/linear': {
        ...pageOrigin,
        target: apiOrigin,
        changeOrigin: true,
      },
      '/api': {
        ...pageOrigin,
        target: apiOrigin,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 500,
    target: browserTarget,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        mobile: path.resolve(__dirname, 'mobile.html'),
        miniChat: path.resolve(__dirname, 'mini-chat.html'),
      },
      external: ['node:child_process', 'node:fs', 'node:path', 'node:url'],
      output: {
        manualChunks(id) {
          if (id.includes('vite/preload-helper') || id.includes('vite/modulepreload-polyfill')) {
            return 'vendor-vite-runtime';
          }
          if (!id.includes('node_modules')) return undefined;
          if (id.endsWith('.css')) return undefined;

          const lastNodeModules = id.lastIndexOf('node_modules/');
          const match = id.slice(lastNodeModules + 'node_modules/'.length);
          if (!match) return undefined;

          const segments = match.split('/');
          const packageName = match.startsWith('@') ? `${segments[0]}/${segments[1]}` : segments[0];

          if (
            packageName === '@shikijs/langs' ||
            packageName === '@shikijs/themes' ||
            packageName === '@codemirror/legacy-modes'
          ) {
            return undefined;
          }

          if (packageName === '@pierre/diffs' || packageName === '@pierre/highlights') {
            return undefined;
          }

          if (packageName === 'react' || packageName === 'react-dom') return 'vendor-react';
          if (packageName === 'zustand' || packageName === 'zustand/middleware') return 'vendor-zustand';

          if (packageName === '@opencode/client') return 'vendor-opencode-client';
          if (packageName.includes('remark') || packageName.includes('rehype') || packageName === 'react-markdown') return 'vendor-markdown';
          if (packageName === '@base-ui/react' || packageName.startsWith('@base-ui')) return 'vendor-base-ui';

          const sanitized = packageName.replace(/^@/, '').replace(/\//g, '-');
          return `vendor-${sanitized}`;
        },
      },
    },
  },
}));

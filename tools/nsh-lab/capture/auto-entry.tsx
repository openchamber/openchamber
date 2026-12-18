import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import '@/index.css';
import '@/styles/fonts';
import '@/styles/katex-css';

async function initialize() {
  if (location.pathname !== '/view') await import('./src/main');
  const [{I18nProvider}, {I18nContext}] = await Promise.all([
    import('@/lib/i18n'), import('@/lib/i18n/react-context'),
  ]);
  Object.assign(window, {
    autoRuntime: {
      React, createRoot, flushSync, I18nProvider, I18nContext,
      loadChunk: (url: string) => import(/* @vite-ignore */ url),
    },
  });
}

void initialize();

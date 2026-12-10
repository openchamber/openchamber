import { app } from 'electron';

app.on('browser-window-created', (_event, window) => {
  window.webContents.on('did-finish-load', () => { if (window.isFocused()) window.webContents.focus(); });
  window.once('show', () => {
    window.setContentSize(Number(process.env.BENCH_WINDOW_WIDTH ?? 1280), Number(process.env.BENCH_WINDOW_HEIGHT ?? 800));
    window.center();
    console.info('[strict-bench] content', JSON.stringify(window.getContentBounds()));
  });
});

await import('./entry.mjs');

import { fflateCompression } from './fflate-compression.ts';
import { runVectors, type VectorResult } from './vector-runner.ts';

type PageWindow = Window & { vectorResults?: { done: boolean; userAgent: string; results: VectorResult[]; error: string | null } };

const page: PageWindow = window;
page.vectorResults = { done: false, userAgent: navigator.userAgent, results: [], error: null };

const report = async () => {
  const started = performance.now();
  try {
    const results = await runVectors(fflateCompression);
    page.vectorResults = { done: true, userAgent: navigator.userAgent, results, error: null };
    const failed = results.filter((result) => !result.ok);
    document.title = failed.length === 0 ? `PASS ${results.length}` : `FAIL ${failed.length}/${results.length}`;
    document.body.textContent = `${document.title} in ${Math.round(performance.now() - started)} ms\n${navigator.userAgent}\n${failed.map((result) => `${result.suite} ${result.name}: ${result.detail}`).join('\n')}`;
  } catch (error) {
    page.vectorResults = { done: true, userAgent: navigator.userAgent, results: [], error: error instanceof Error ? error.message : String(error) };
    document.title = 'ERROR';
  }
  const target = new URLSearchParams(location.search).get('report');
  if (target) await fetch(target, { method: 'POST', body: JSON.stringify(page.vectorResults) });
};

void report();

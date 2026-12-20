export function onNextFrame(run: (time: number) => void): () => void {
  const frame = window.requestAnimationFrame(run);
  return () => window.cancelAnimationFrame(frame);
}

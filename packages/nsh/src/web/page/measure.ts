const preparations = new Set<() => void>();

export function beforeMeasure(prepare: () => void): void {
  preparations.add(prepare);
}

export function prepareMeasure(): void {
  for (const prepare of preparations) prepare();
}

export const calmTemp = (text: string): string => text.replace(/oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g, 'oc-integrate-<tmp>');

export const hashText = (text: string): string => new Bun.CryptoHasher('sha256').update(text).digest('hex');

export const lineDelta = (before: string, after: string): string => {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA -= 1; endB -= 1; }
  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  if (midA.length * midB.length > 4_000_000) {
    return [...midA.map((line) => `-${line}`), ...midB.map((line) => `+${line}`)].join('\n');
  }
  const n = midA.length;
  const m = midB.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    if (!row || !nextRow) continue;
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] = midA[i] === midB[j] ? (nextRow[j + 1] ?? 0) + 1 : Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) { i += 1; j += 1; }
    else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) { out.push(`-${midA[i]}`); i += 1; }
    else { out.push(`+${midB[j]}`); j += 1; }
  }
  while (i < n) { out.push(`-${midA[i]}`); i += 1; }
  while (j < m) { out.push(`+${midB[j]}`); j += 1; }
  return out.join('\n');
};

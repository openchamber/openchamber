import React from 'react';

type Shown = { blob: Blob; matched: Blob };

const mayHoldSameImage = (a: Blob, b: Blob) => a.size === b.size && a.type === b.type;

async function sameBlobBytes(a: Blob, b: Blob): Promise<boolean> {
  const [left, right] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const words = left.byteLength >>> 2;
  const leftWords = new Uint32Array(left, 0, words);
  const rightWords = new Uint32Array(right, 0, words);
  for (let index = 0; index < words; index += 1) if (leftWords[index] !== rightWords[index]) return false;
  const leftTail = new Uint8Array(left, words << 2);
  const rightTail = new Uint8Array(right, words << 2);
  return leftTail.every((byte, index) => byte === rightTail[index]);
}

export function useBlobImageUrl(blob: Blob | undefined): string | undefined {
  const [shown, setShown] = React.useState<Shown | null>(null);
  const [asset, setAsset] = React.useState<{ blob: Blob; url: string } | null>(null);
  const shownBlob = shown?.blob;

  React.useLayoutEffect(() => {
    if (!blob) {
      setShown(null);
      return;
    }
    if (shown?.matched === blob) return;
    if (!shown || !mayHoldSameImage(shown.blob, blob)) {
      setShown({ blob, matched: blob });
      return;
    }
    let current = true;
    void sameBlobBytes(shown.blob, blob).catch(() => false).then((same) => {
      if (current) setShown({ blob: same ? shown.blob : blob, matched: blob });
    });
    return () => {
      current = false;
    };
  }, [blob, shown]);

  React.useLayoutEffect(() => {
    if (!shownBlob) {
      setAsset(null);
      return;
    }
    const url = URL.createObjectURL(shownBlob);
    setAsset({ blob: shownBlob, url });
    return () => URL.revokeObjectURL(url);
  }, [shownBlob]);

  if (!blob || !shown || asset?.blob !== shown.blob) return undefined;
  return shown.matched === blob || mayHoldSameImage(shown.blob, blob) ? asset.url : undefined;
}

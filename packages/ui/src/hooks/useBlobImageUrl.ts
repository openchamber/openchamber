import React from 'react';

export function useBlobImageUrl(blob: Blob | undefined): string | undefined {
  const [asset, setAsset] = React.useState<{ blob: Blob; url: string } | null>(null);
  React.useLayoutEffect(() => {
    if (!blob) {
      setAsset(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setAsset({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return blob && asset?.blob === blob ? asset.url : undefined;
}

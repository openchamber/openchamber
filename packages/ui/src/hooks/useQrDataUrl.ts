import QRCode from 'qrcode';
import React from 'react';

export const useQrDataUrl = (text: string | null): string | null => {
  const [rendered, setRendered] = React.useState<{ text: string; url: string } | null>(null);
  React.useEffect(() => {
    if (!text) return undefined;
    let cancelled = false;
    void QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: 1, width: 320 })
      .then((url) => { if (!cancelled) setRendered({ text, url }); })
      .catch(() => { if (!cancelled) setRendered(null); });
    return () => { cancelled = true; };
  }, [text]);
  return rendered && rendered.text === text ? rendered.url : null;
};

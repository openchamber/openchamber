import QRCode from "qrcode";

export async function tunnelQrImage(url: string): Promise<string> {
  const svg = await QRCode.toString(url, { type: "svg", width: 256, margin: 2, errorCorrectionLevel: "M" });
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

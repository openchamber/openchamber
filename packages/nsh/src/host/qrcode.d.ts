type SvgOptions = {
  type: "svg";
  width: number;
  margin: number;
  errorCorrectionLevel: "L" | "M" | "Q" | "H";
};

declare const QRCode: {
  toString(text: string, options: SvgOptions): Promise<string>;
};

export default QRCode;

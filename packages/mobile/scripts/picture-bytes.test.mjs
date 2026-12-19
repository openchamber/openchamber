import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

// The checks a picture passes before iOS is asked for Photos access are Foundation and ImageIO
// only, so they run on the Mac as they run on the phone. Photos access and the save itself need
// a simulator or device run.

const swiftc = '/usr/bin/swiftc';
const source = fileURLToPath(new URL('../ios/App/App/PictureBytes.swift', import.meta.url));

const main = String.raw`
import CoreGraphics
import Foundation
import ImageIO

func check(_ condition: Bool, _ message: String, line: Int = #line) {
    if !condition { FileHandle.standardError.write("line \(line): \(message)\n".data(using: .utf8)!); exit(1) }
}

func encode(_ type: String, width: Int = 64, height: Int = 48) -> Data {
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.setFillColor(CGColor(red: 0.2, green: 0.5, blue: 0.9, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let output = NSMutableData()
    let destination = CGImageDestinationCreateWithData(output, type as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, context.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(destination))
    return output as Data
}

func bigEndian(_ value: UInt32) -> [UInt8] { [24, 16, 8, 0].map { UInt8((value >> $0) & 0xFF) } }

func crc32(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0xFFFF_FFFF
    for byte in bytes {
        crc ^= UInt32(byte)
        for _ in 0..<8 { crc = (crc >> 1) ^ (0xEDB8_8320 & (0 &- (crc & 1))) }
    }
    return ~crc
}

/// A grayscale PNG written chunk by chunk, so the header can claim any size.
func png(width: UInt32, height: UInt32, bitDepth: UInt8 = 8, idat: [UInt8]?) -> Data {
    func chunk(_ type: String, _ body: [UInt8]) -> [UInt8] {
        let typed = Array(type.utf8) + body
        return bigEndian(UInt32(body.count)) + typed + bigEndian(crc32(typed))
    }
    var bytes: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    bytes += chunk("IHDR", bigEndian(width) + bigEndian(height) + [bitDepth, 0, 0, 0, 0])
    if let idat { bytes += chunk("IDAT", idat) }
    bytes += chunk("IEND", [])
    return Data(bytes)
}

/// A zlib stream of zero bytes (every row filter 0, every pixel black).
func zeros(count: Int) -> [UInt8] {
    let deflated = try! (Data(count: count) as NSData).compressed(using: .zlib) as Data
    return [0x78, 0x01] + [UInt8](deflated) + bigEndian(UInt32(count % 65521) << 16 | 1)
}

let pngData = encode("public.png")
let jpegData = encode("public.jpeg")
let gifData = encode("com.compuserve.gif")
let heicData = encode("public.heic")
// A 1x1 lossless WebP; ImageIO decodes WebP but cannot write it.
let webpData = Data(base64Encoded: "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")!

func bytes(_ text: String) -> Data { Data(text.utf8) }

switch CommandLine.arguments[1] {
case "signatures":
    check(PictureBytes.format(of: Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0])) == .png, "PNG")
    check(PictureBytes.format(of: Data([0xFF, 0xD8, 0xFF, 0xE0])) == .jpeg, "JPEG")
    check(PictureBytes.format(of: bytes("GIF87a....")) == .gif, "GIF87a")
    check(PictureBytes.format(of: bytes("GIF89a....")) == .gif, "GIF89a")
    check(PictureBytes.format(of: bytes("RIFF\u{0}\u{0}\u{0}\u{0}WEBPVP8 ")) == .webp, "WebP")
    for brand in ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"] {
        check(PictureBytes.format(of: bytes("\u{0}\u{0}\u{0}\u{18}ftyp\(brand)")) == .heic, "HEIF brand \(brand)")
    }
    check(PictureBytes.format(of: bytes("\u{0}\u{0}\u{0}\u{18}ftypavif")) == nil, "AVIF is not HEIC")
    check(PictureBytes.format(of: bytes("RIFF\u{0}\u{0}\u{0}\u{0}WAVEfmt ")) == nil, "a RIFF that is not WebP")
    check(PictureBytes.format(of: bytes("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")) == nil, "SVG")
    check(PictureBytes.format(of: bytes("<?xml version=\"1.0\"?><svg/>")) == nil, "SVG with a prolog")
    check(PictureBytes.format(of: Data([0x89, 0x50, 0x4E])) == nil, "a cut signature")
    check(PictureBytes.format(of: Data()) == nil, "no bytes")
    var generator = SystemRandomNumberGenerator()
    var random = Data((0..<4096).map { _ in UInt8.random(in: 0...255, using: &generator) })
    random[0] = 0x00
    check(PictureBytes.check(random) == nil, "random bytes")
    check(PictureBytes.check(bytes("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"/>")) == nil, "SVG is refused")
case "decodes":
    check(PictureBytes.check(pngData) == .png, "a real PNG decodes")
    check(PictureBytes.check(jpegData) == .jpeg, "a real JPEG decodes")
    check(PictureBytes.check(gifData) == .gif, "a real GIF decodes")
    check(PictureBytes.check(webpData) == .webp, "a real WebP decodes")
    check(PictureBytes.check(heicData) == .heic, "a real HEIC decodes")
    check(PictureBytes.check(Data(pngData.prefix(8)) + Data((0..<200).map { UInt8(($0 * 37 + 11) & 0xFF) })) == nil,
          "a PNG signature followed by garbage")
    check(PictureBytes.check(png(width: 64, height: 48, idat: nil)) == nil, "a PNG without image data")
    check(PictureBytes.check(png(width: 1000, height: 1000, idat: [0x78, 0x01, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])) == nil,
          "a PNG whose image data is far too short for its size")
case "jpeg-named-png":
    let format = PictureBytes.check(jpegData)!
    check(PictureBytes.fileName("photo.png", format: format) == "photo.jpg", "the detected format names the file")
    check(PictureBytes.fileName("photo.webp", format: PictureBytes.check(heicData)!) == "photo.heic", "HEIC")
case "byte-limit":
    check(PictureBytes.maxEncodedLength == 4 * ((PictureBytes.maxBytes + 2) / 3), "the base64 limit matches the byte limit")
    var padded = pngData
    padded.append(Data(count: PictureBytes.maxBytes - padded.count))
    check(PictureBytes.check(padded) == .png, "a picture of exactly 50 MB is accepted")
    padded.append(0)
    check(PictureBytes.check(padded) == nil, "one byte more is refused")
case "pixel-limit":
    check(PictureBytes.fitsPixelLimit(width: 10_000, height: 10_000), "100 million pixels fit")
    check(!PictureBytes.fitsPixelLimit(width: 10_000, height: 10_001), "one row more does not")
    check(!PictureBytes.fitsPixelLimit(width: 0, height: 5), "an empty picture does not")
    check(!PictureBytes.fitsPixelLimit(width: Int.max, height: 2), "an overflowing size does not")
    // 20000x20000 one-bit pixels: 50 MB of rows that deflate to a valid, small PNG.
    let huge = png(width: 20_000, height: 20_000, bitDepth: 1, idat: zeros(count: 20_000 * (1 + 20_000 / 8)))
    check(huge.count < PictureBytes.maxBytes, "the huge PNG is small in bytes")
    let source = CGImageSourceCreateWithData(huge as CFData, nil)!
    let size = PictureBytes.dimensions(of: source)
    check(size?.width == 20_000 && size?.height == 20_000, "the header gives the size without a decode")
    check(PictureBytes.check(huge) == nil, "400 million pixels are refused")
case "names":
    let cases: [(String, PictureFormat, String)] = [
        ("photo.png", .png, "photo.png"),
        ("a/b/c/photo.png", .png, "photo.png"),
        ("C:\\Users\\me\\pic.jpeg", .jpeg, "pic.jpg"),
        ("../../etc/passwd", .png, "passwd.png"),
        ("evil\u{202E}gnp.exe", .png, "evilgnp.png"),
        ("\u{200E}\u{200F}\u{061C}\u{2066}x\u{2069}\u{202A}\u{202D}.gif", .gif, "x.gif"),
        ("a\u{0}b\u{1F}c\u{7F}d\u{85}e\u{9F}.png", .png, "abcde.png"),
        ("line\nbreak.png", .png, "linebreak.png"),
        ("  spaced  .png", .png, "spaced.png"),
        ("", .png, "image.png"),
        ("   ", .webp, "image.webp"),
        (".png", .png, "image.png"),
        ("...", .png, "image.png"),
        ("folder/", .png, "image.png"),
        ("\u{202E}", .png, "image.png"),
        ("archive.tar.gz", .png, "archive.tar.png"),
        ("v1.2 notes", .png, "v1.2 notes.png"),
        ("no extension", .heic, "no extension.heic"),
        ("a:b?c*d|e<f>g\"h.png", .png, "a_b_c_d_e_f_g_h.png"),
        ("Фото 🌅.png", .png, "Фото 🌅.png"),
        (String(repeating: "a", count: 300) + ".png", .png, String(repeating: "a", count: 100) + ".png"),
        (String(repeating: "é", count: 150), .jpeg, String(repeating: "é", count: 100) + ".jpg"),
    ]
    for (input, format, expected) in cases {
        let name = PictureBytes.fileName(input, format: format)
        check(name == expected, "\(input.debugDescription) became \(name.debugDescription), not \(expected.debugDescription)")
    }
default:
    check(false, "unknown group")
}
exit(0)
`;

const runnable = process.platform === 'darwin' && existsSync(swiftc);
let built;
let scratch;

const build = () => {
  built ??= (async () => {
    scratch = await mkdtemp(join(tmpdir(), 'openchamber-picture-bytes-'));
    const mainPath = join(scratch, 'main.swift');
    const binary = join(scratch, 'picture-bytes');
    await writeFile(mainPath, main);
    await execute(swiftc, ['-module-cache-path', join(scratch, 'modules'), source, mainPath, '-o', binary]);
    return binary;
  })();
  return built;
};

const execute = async (command, args) => {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (data) => { errors += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, errors);
};

const run = async (group) => execute(await build(), [group]);

after(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

const darwin = { skip: !runnable, timeout: 180_000 };

test('only PNG, JPEG, GIF, WebP and HEIC signatures are pictures', darwin, () => run('signatures'));
test('a supported picture decodes, a broken one is refused', darwin, () => run('decodes'));
test('the extension comes from the detected format', darwin, () => run('jpeg-named-png'));
test('a picture over 50 MB is refused', darwin, () => run('byte-limit'));
test('a picture over 100 million pixels is refused before it is decoded', darwin, () => run('pixel-limit'));
test('the saved name keeps the last segment without control or bidi characters', darwin, () => run('names'));

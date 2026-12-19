import Foundation
import ImageIO

/// A picture format the app saves to Photos, detected from the bytes alone (PictureSave.swift).
enum PictureFormat: String {
    case png, jpeg, gif, webp, heic

    var fileExtension: String { self == .jpeg ? "jpg" : rawValue }

    var typeIdentifier: String {
        switch self {
        case .png: return "public.png"
        case .jpeg: return "public.jpeg"
        case .gif: return "com.compuserve.gif"
        case .webp: return "org.webmproject.webp"
        case .heic: return "public.heic"
        }
    }
}

/// The checks a picture passes before the app asks for Photos access. Foundation and ImageIO
/// only, so `scripts/picture-bytes.test.mjs` runs them on the Mac. Android's `PictureBytes.java`
/// applies the same rules.
enum PictureBytes {
    static let maxBytes = 50 * 1024 * 1024
    static let maxPixels = 100_000_000
    /// Base64 length of `maxBytes`; a longer string is refused before it is decoded.
    static let maxEncodedLength = (maxBytes + 2) / 3 * 4
    static let maxNameLength = 100

    private static let heifBrands: Set<String> = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]

    static func format(of data: Data) -> PictureFormat? {
        let bytes = [UInt8](data.prefix(12))
        func ascii(_ range: Range<Int>) -> String? {
            guard bytes.count >= range.upperBound else { return nil }
            return String(bytes: bytes[range], encoding: .ascii)
        }
        if bytes.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return .png }
        if bytes.starts(with: [0xFF, 0xD8, 0xFF]) { return .jpeg }
        if let magic = ascii(0..<6), magic == "GIF87a" || magic == "GIF89a" { return .gif }
        if ascii(0..<4) == "RIFF", ascii(8..<12) == "WEBP" { return .webp }
        if ascii(4..<8) == "ftyp", let brand = ascii(8..<12), heifBrands.contains(brand) { return .heic }
        return nil
    }

    private static let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary

    /// The format of a picture the app may save, or nil when the bytes are not a supported
    /// picture, are over the byte or pixel limit, or do not decode. The size comes from the
    /// header; only a picture within the pixel limit is decoded, at a small size.
    static func check(_ data: Data) -> PictureFormat? {
        guard data.count <= maxBytes, let format = format(of: data),
              let source = CGImageSourceCreateWithData(data as CFData, sourceOptions),
              let size = dimensions(of: source),
              fitsPixelLimit(width: size.width, height: size.height) else { return nil }
        let thumbnailOptions = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 256,
            kCGImageSourceShouldCacheImmediately: true,
        ] as CFDictionary
        return CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions) == nil ? nil : format
    }

    /// Width and height from the header, without decoding the pixels.
    static func dimensions(of source: CGImageSource) -> (width: Int, height: Int)? {
        guard CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, sourceOptions) as? [CFString: Any],
              let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
              let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue else { return nil }
        return (width, height)
    }

    static func fitsPixelLimit(width: Int, height: Int) -> Bool {
        guard width > 0, height > 0 else { return false }
        let (pixels, overflow) = width.multipliedReportingOverflow(by: height)
        return !overflow && pixels <= maxPixels
    }

    /// The name the picture is saved under: the last path segment of what the page sent,
    /// without control or bidi characters, at most 100 characters before the extension of the
    /// detected format. "image" when nothing is left.
    static func fileName(_ displayName: String, format: PictureFormat) -> String {
        "\(baseName(displayName)).\(format.fileExtension)"
    }

    static func baseName(_ displayName: String) -> String {
        let segment = displayName.split(omittingEmptySubsequences: false) { $0 == "/" || $0 == "\\" }.last.map(String.init) ?? ""
        var scalars = String.UnicodeScalarView()
        for scalar in segment.unicodeScalars where !isHidden(scalar) {
            scalars.append(invalidInFileNames.contains(scalar) ? "_" : scalar)
        }
        var name = String(scalars).trimmingCharacters(in: .whitespacesAndNewlines)
        if let dot = name.lastIndex(of: "."), isExtension(name[name.index(after: dot)...]) {
            name = String(name[..<dot])
        }
        name = String(name.drop { $0 == "." }).trimmingCharacters(in: .whitespacesAndNewlines)
        name = String(name.prefix(maxNameLength)).trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? "image" : name
    }

    /// Characters FAT file systems refuse; Android's legacy storage writes through such rules.
    private static let invalidInFileNames: Set<Unicode.Scalar> = ["\"", "*", ":", "<", ">", "?", "|"]

    private static func isHidden(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x00...0x1F, 0x7F...0x9F, 0x200E, 0x200F, 0x061C, 0x202A...0x202E, 0x2066...0x2069: return true
        default: return false
        }
    }

    private static func isExtension(_ text: Substring) -> Bool {
        (1...5).contains(text.count) && text.unicodeScalars.allSatisfy { $0.isASCII && CharacterSet.alphanumerics.contains($0) }
    }
}

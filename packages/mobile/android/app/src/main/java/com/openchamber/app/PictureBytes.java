package com.openchamber.app;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * The rules a picture passes before PictureSaveChannel asks for storage access or writes it,
 * and the name it is saved under. Plain Java, so the JVM unit tests run it; iOS applies the
 * same rules in PictureBytes.swift.
 */
final class PictureBytes {

    static final String SAVED = "saved";
    static final String DENIED = "denied";
    static final String DENIED_PERMANENTLY = "denied-permanently";
    static final String STORAGE_FULL = "storage-full";
    static final String UNSUPPORTED = "unsupported";
    static final String BUSY = "busy";
    static final String FAILED = "failed";

    static final int MAX_BYTES = 50 * 1024 * 1024;
    /** Base64 length of MAX_BYTES; a longer string is refused before it is decoded. */
    static final int MAX_ENCODED_LENGTH = (MAX_BYTES + 2) / 3 * 4;
    static final long MAX_PIXELS = 100_000_000L;
    static final int MAX_NAME_LENGTH = 100;
    private static final int MAX_FILE_NAME_BYTES = 255;
    /** The long side the check decode aims for. */
    static final int CHECK_SIZE = 256;

    enum Format {
        PNG("png", "image/png"),
        JPEG("jpg", "image/jpeg"),
        GIF("gif", "image/gif"),
        WEBP("webp", "image/webp"),
        HEIC("heic", "image/heic");

        final String extension;
        final String mimeType;

        Format(String extension, String mimeType) {
            this.extension = extension;
            this.mimeType = mimeType;
        }
    }

    interface NameTaken {
        boolean test(String name);
    }

    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
    private static final Set<String> HEIF_BRANDS = new HashSet<>(Arrays.asList(
        "heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"));
    private static final String INVALID_IN_FILE_NAMES = "\"*:<>?|";

    private PictureBytes() {}

    /** The format the bytes start with, or null for anything else, SVG included. */
    static Format detect(byte[] bytes) {
        if (bytes == null) {
            return null;
        }
        if (startsWith(bytes, PNG_SIGNATURE)) {
            return Format.PNG;
        }
        if (startsWith(bytes, new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF})) {
            return Format.JPEG;
        }
        String gif = ascii(bytes, 0, 6);
        if ("GIF87a".equals(gif) || "GIF89a".equals(gif)) {
            return Format.GIF;
        }
        if ("RIFF".equals(ascii(bytes, 0, 4)) && "WEBP".equals(ascii(bytes, 8, 12))) {
            return Format.WEBP;
        }
        if ("ftyp".equals(ascii(bytes, 4, 8)) && HEIF_BRANDS.contains(ascii(bytes, 8, 12))) {
            return Format.HEIC;
        }
        return null;
    }

    static boolean fitsPixelLimit(int width, int height) {
        return width > 0 && height > 0 && (long) width * height <= MAX_PIXELS;
    }

    /** The power of two that brings the long side of the picture near CHECK_SIZE. */
    static int sampleSize(int width, int height) {
        int longSide = Math.max(width, height);
        int sample = 1;
        while (longSide / (sample * 2) >= CHECK_SIZE) {
            sample *= 2;
        }
        return sample;
    }

    /**
     * The name without its extension: the last path segment of what the page sent, without
     * control or bidi characters, at most 100 characters. "image" when nothing is left.
     */
    static String baseName(String displayName) {
        String segment = displayName == null ? "" : displayName;
        int slash = Math.max(segment.lastIndexOf('/'), segment.lastIndexOf('\\'));
        segment = segment.substring(slash + 1);
        StringBuilder kept = new StringBuilder(segment.length());
        segment.codePoints().filter(point -> !isHidden(point)).forEach(point ->
            kept.appendCodePoint(INVALID_IN_FILE_NAMES.indexOf(point) >= 0 ? '_' : point));
        String name = trim(kept.toString());
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && isExtension(name.substring(dot + 1))) {
            name = name.substring(0, dot);
        }
        int start = 0;
        while (start < name.length() && name.charAt(start) == '.') {
            start++;
        }
        name = trim(name.substring(start));
        if (name.codePointCount(0, name.length()) > MAX_NAME_LENGTH) {
            name = trim(name.substring(0, name.offsetByCodePoints(0, MAX_NAME_LENGTH)));
        }
        return name.isEmpty() ? "image" : name;
    }

    /**
     * The base name cut to what a folder accepts: a file name there is at most 255 bytes, with
     * room left for the extension and the longest number of {@link #uniqueName}.
     */
    static String fitFileName(String base, String extension) {
        int room = MAX_FILE_NAME_BYTES - (" (9999)." + extension).length();
        int end = 0;
        int bytes = 0;
        while (end < base.length()) {
            int next = base.offsetByCodePoints(end, 1);
            bytes += base.substring(end, next).getBytes(StandardCharsets.UTF_8).length;
            if (bytes > room) {
                return trim(base.substring(0, end));
            }
            end = next;
        }
        return base;
    }

    /**
     * "name.ext", or "name (1).ext", "name (2).ext"... when taken; null when every number up to
     * 9999 is taken. Names are compared as the predicate decides.
     */
    static String uniqueName(String base, String extension, NameTaken taken) {
        String name = base + "." + extension;
        for (int number = 1; taken.test(name); number++) {
            if (number > 9999) {
                return null;
            }
            name = base + " (" + number + ")." + extension;
        }
        return name;
    }

    /** Whether a write failed because the storage is full (ENOSPC anywhere in the cause chain). */
    static boolean isNoSpace(Throwable error) {
        for (int depth = 0; error != null && depth < 8; depth++, error = error.getCause()) {
            String message = error.getMessage();
            if (message != null && (message.contains("ENOSPC") || message.contains("No space left on device"))) {
                return true;
            }
        }
        return false;
    }

    /** Only the app's own document may save: the main frame, from the app's origin. */
    static boolean accepts(boolean isMainFrame, String sourceOrigin, String appOrigin) {
        return isMainFrame && appOrigin != null && appOrigin.equals(sourceOrigin);
    }

    private static boolean isHidden(int point) {
        return point <= 0x1F
            || (point >= 0x7F && point <= 0x9F)
            || point == 0x200E || point == 0x200F || point == 0x061C
            || (point >= 0x202A && point <= 0x202E)
            || (point >= 0x2066 && point <= 0x2069);
    }

    private static boolean isExtension(String text) {
        if (text.isEmpty() || text.length() > 5) {
            return false;
        }
        for (int index = 0; index < text.length(); index++) {
            char character = text.charAt(index);
            boolean alphanumeric = (character >= 'a' && character <= 'z')
                || (character >= 'A' && character <= 'Z')
                || (character >= '0' && character <= '9');
            if (!alphanumeric) {
                return false;
            }
        }
        return true;
    }

    private static String trim(String text) {
        int start = 0;
        int end = text.length();
        while (start < end && isBlank(text.codePointAt(start))) {
            start += Character.charCount(text.codePointAt(start));
        }
        while (end > start && isBlank(text.codePointBefore(end))) {
            end -= Character.charCount(text.codePointBefore(end));
        }
        return text.substring(start, end);
    }

    private static boolean isBlank(int point) {
        return Character.isWhitespace(point) || Character.isSpaceChar(point);
    }

    private static boolean startsWith(byte[] bytes, byte[] prefix) {
        if (bytes.length < prefix.length) {
            return false;
        }
        for (int index = 0; index < prefix.length; index++) {
            if (bytes[index] != prefix[index]) {
                return false;
            }
        }
        return true;
    }

    private static String ascii(byte[] bytes, int from, int to) {
        return bytes.length < to ? null : new String(bytes, from, to - from, StandardCharsets.US_ASCII);
    }
}

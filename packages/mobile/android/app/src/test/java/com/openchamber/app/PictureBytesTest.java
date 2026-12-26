package com.openchamber.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Random;
import java.util.Set;
import org.junit.Test;

public class PictureBytesTest {

    private static byte[] bytes(int... values) {
        byte[] result = new byte[values.length];
        for (int index = 0; index < values.length; index++) {
            result[index] = (byte) values[index];
        }
        return result;
    }

    private static byte[] ascii(String text) {
        return text.getBytes(StandardCharsets.ISO_8859_1);
    }

    private static String fileName(String displayName, PictureBytes.Format format) {
        return PictureBytes.uniqueName(PictureBytes.baseName(displayName), format.extension, name -> false);
    }

    @Test
    public void eachSupportedSignatureIsDetected() {
        assertEquals(PictureBytes.Format.PNG, PictureBytes.detect(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0)));
        assertEquals(PictureBytes.Format.JPEG, PictureBytes.detect(bytes(0xFF, 0xD8, 0xFF, 0xE0)));
        assertEquals(PictureBytes.Format.GIF, PictureBytes.detect(ascii("GIF87a....")));
        assertEquals(PictureBytes.Format.GIF, PictureBytes.detect(ascii("GIF89a....")));
        assertEquals(PictureBytes.Format.WEBP, PictureBytes.detect(ascii("RIFF\0\0\0\0WEBPVP8 ")));
        for (String brand : new String[] {"heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"}) {
            assertEquals(brand, PictureBytes.Format.HEIC, PictureBytes.detect(ascii("\0\0\0\u0018ftyp" + brand)));
        }
    }

    @Test
    public void svgAndOtherBytesAreNotPictures() {
        assertNull(PictureBytes.detect(ascii("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")));
        assertNull(PictureBytes.detect(ascii("<?xml version=\"1.0\"?><svg/>")));
        assertNull(PictureBytes.detect(ascii("\0\0\0\u0018ftypavif")));
        assertNull(PictureBytes.detect(ascii("RIFF\0\0\0\0WAVEfmt ")));
        assertNull(PictureBytes.detect(bytes(0x89, 0x50, 0x4E)));
        assertNull(PictureBytes.detect(new byte[0]));
        assertNull(PictureBytes.detect(null));
        byte[] random = new byte[4096];
        new Random(7).nextBytes(random);
        random[0] = 0;
        assertNull(PictureBytes.detect(random));
    }

    @Test
    public void theExtensionComesFromTheDetectedFormat() {
        PictureBytes.Format format = PictureBytes.detect(bytes(0xFF, 0xD8, 0xFF, 0xE0));
        assertEquals("photo.jpg", fileName("photo.png", format));
        assertEquals("photo.heic", fileName("photo.webp", PictureBytes.Format.HEIC));
        assertEquals("image/jpeg", format.mimeType);
    }

    @Test
    public void theByteLimitIs50MegabytesAndItsBase64Length() {
        assertEquals(50 * 1024 * 1024, PictureBytes.MAX_BYTES);
        assertEquals(4 * ((PictureBytes.MAX_BYTES + 2) / 3), PictureBytes.MAX_ENCODED_LENGTH);
    }

    @Test
    public void thePixelLimitIs100MillionPixels() {
        assertTrue(PictureBytes.fitsPixelLimit(10_000, 10_000));
        assertFalse(PictureBytes.fitsPixelLimit(10_000, 10_001));
        assertFalse(PictureBytes.fitsPixelLimit(20_000, 20_000));
        assertFalse(PictureBytes.fitsPixelLimit(Integer.MAX_VALUE, Integer.MAX_VALUE));
        assertFalse(PictureBytes.fitsPixelLimit(0, 5));
        assertFalse(PictureBytes.fitsPixelLimit(-1, -1));
    }

    @Test
    public void theCheckDecodeBringsTheLongSideNear256() {
        assertEquals(1, PictureBytes.sampleSize(300, 200));
        assertEquals(2, PictureBytes.sampleSize(512, 10));
        assertEquals(32, PictureBytes.sampleSize(10_000, 10_000));
        assertEquals(256, PictureBytes.sampleSize(100_000, 1_000));
    }

    @Test
    public void theNameKeepsTheLastSegmentWithoutControlOrBidiCharacters() {
        assertEquals("photo.png", fileName("a/b/c/photo.png", PictureBytes.Format.PNG));
        assertEquals("pic.jpg", fileName("C:\\Users\\me\\pic.jpeg", PictureBytes.Format.JPEG));
        assertEquals("passwd.png", fileName("../../etc/passwd", PictureBytes.Format.PNG));
        assertEquals("evilgnp.png", fileName("evil\u202Egnp.exe", PictureBytes.Format.PNG));
        assertEquals("x.gif", fileName("\u200E\u200F\u061C\u2066x\u2069\u202A\u202D.gif", PictureBytes.Format.GIF));
        assertEquals("abcde.png", fileName("a\u0000b\u001Fc\u007Fd\u0085e\u009F.png", PictureBytes.Format.PNG));
        assertEquals("linebreak.png", fileName("line\nbreak.png", PictureBytes.Format.PNG));
        assertEquals("spaced.png", fileName("  spaced  .png", PictureBytes.Format.PNG));
        assertEquals("archive.tar.png", fileName("archive.tar.gz", PictureBytes.Format.PNG));
        assertEquals("v1.2 notes.png", fileName("v1.2 notes", PictureBytes.Format.PNG));
        assertEquals("a_b_c_d_e_f_g_h.png", fileName("a:b?c*d|e<f>g\"h.png", PictureBytes.Format.PNG));
        assertEquals("Фото \uD83C\uDF05.png", fileName("Фото \uD83C\uDF05.png", PictureBytes.Format.PNG));
    }

    @Test
    public void anEmptyNameBecomesImage() {
        for (String empty : new String[] {"", "   ", ".png", "...", "folder/", "\u202E", null}) {
            assertEquals(String.valueOf(empty), "image.webp", fileName(empty, PictureBytes.Format.WEBP));
        }
    }

    @Test
    public void theNameIsCappedAt100Characters() {
        assertEquals(repeat("a", 100) + ".png", fileName(repeat("a", 300) + ".png", PictureBytes.Format.PNG));
        // A cap inside a surrogate pair would leave half a character.
        String emoji = "\uD83C\uDF05";
        assertEquals(repeat(emoji, 100) + ".png", fileName(repeat(emoji, 150), PictureBytes.Format.PNG));
    }

    @Test
    public void aLongNonLatinNameFitsAFolder() {
        String cut = PictureBytes.fitFileName(repeat("\u56FE", 100), "png");
        assertEquals(repeat("\u56FE", 81), cut);
        assertTrue((cut + " (9999).png").getBytes(StandardCharsets.UTF_8).length <= 255);
        assertEquals("photo", PictureBytes.fitFileName("photo", "png"));
    }

    @Test
    public void aTakenNameGetsTheNextNumber() {
        Set<String> taken = new HashSet<>(Arrays.asList("photo.png", "photo (1).png", "photo (3).png"));
        assertEquals("photo (2).png", PictureBytes.uniqueName("photo", "png", taken::contains));
        assertEquals("photo.jpg", PictureBytes.uniqueName("photo", "jpg", taken::contains));
        assertNull(PictureBytes.uniqueName("photo", "png", name -> true));
    }

    @Test
    public void aFullDiskIsRecognisedAnywhereInTheCauseChain() {
        assertTrue(PictureBytes.isNoSpace(new IOException("write failed: ENOSPC (No space left on device)")));
        assertTrue(PictureBytes.isNoSpace(new RuntimeException(new IOException("No space left on device"))));
        assertFalse(PictureBytes.isNoSpace(new IOException("write failed: EIO (I/O error)")));
        assertFalse(PictureBytes.isNoSpace(new IOException()));
        assertFalse(PictureBytes.isNoSpace(null));
    }

    @Test
    public void onlyTheMainFrameOfTheAppOriginMaySave() {
        assertTrue(PictureBytes.accepts(true, "https://localhost", "https://localhost"));
        assertFalse(PictureBytes.accepts(false, "https://localhost", "https://localhost"));
        assertFalse(PictureBytes.accepts(true, "https://example.com", "https://localhost"));
        assertFalse(PictureBytes.accepts(true, "http://localhost", "https://localhost"));
        assertFalse(PictureBytes.accepts(true, "https://localhost:8443", "https://localhost"));
        assertFalse(PictureBytes.accepts(true, "null", "https://localhost"));
        assertFalse(PictureBytes.accepts(true, null, "https://localhost"));
        assertFalse(PictureBytes.accepts(true, "https://localhost", null));
    }

    private static String repeat(String text, int count) {
        StringBuilder builder = new StringBuilder();
        for (int index = 0; index < count; index++) {
            builder.append(text);
        }
        return builder.toString();
    }
}

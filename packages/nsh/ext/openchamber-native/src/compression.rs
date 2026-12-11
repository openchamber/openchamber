//! The codec behind `CompressionStream` and `DecompressionStream`
//! (`src/host/compression.ts`): NSH's runtime has neither, and packages/ui
//! gunzips relay bodies and terminal snapshots through them.
//!
//! One [`CompressionCodec`] per stream holds an incremental deflate or
//! inflate state (flate2), so each chunk is coded as it arrives and only
//! what the chunk yields crosses back to JS. The three formats of the
//! Compression Streams spec:
//!
//! - `"deflate"`: the zlib format (RFC 1950), header and Adler-32.
//! - `"deflate-raw"`: bare deflate (RFC 1951).
//! - `"gzip"`: one gzip member (RFC 1952). The header (with its optional
//!   extra field, name, comment and header CRC) and the trailer (CRC-32 and
//!   length) are read and checked here around a raw inflate; the encoder
//!   writes a 10-byte header without a name or time.
//!
//! Decoding fails with a `TypeError`, as Chromium's does, on corrupt data,
//! on input that ends before the compressed data does, and on any byte after
//! its end, a second gzip member included (Chromium takes one member; RFC
//! 1952 allows more, which no caller sends). After a failure, or once
//! `finish` ran, the codec refuses further input.

use flate2::{Compress, Compression as Level, Crc, Decompress, FlushCompress, FlushDecompress, Status};
use nsh_core::prelude::*;

/// Output space added per step while a chunk is coded.
const STEP: usize = 32 * 1024;

const GZIP_MAGIC: [u8; 2] = [0x1f, 0x8b];
const GZIP_DEFLATE: u8 = 8;
/// No flags, no modification time, no extra flags, OS "unknown" (as flate2's
/// `GzBuilder` writes).
const GZIP_HEADER: [u8; 10] = [0x1f, 0x8b, GZIP_DEFLATE, 0, 0, 0, 0, 0, 0, 0xff];
const GZIP_TRAILER_LEN: usize = 8;
const FHCRC: u8 = 0x02;
const FEXTRA: u8 = 0x04;
const FNAME: u8 = 0x08;
const FCOMMENT: u8 = 0x10;
const FRESERVED: u8 = 0xe0;

/// A `CompressionFormat` of the Compression Streams spec.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Gzip,
    Deflate,
    DeflateRaw,
}

impl Format {
    /// The format named `value` (the spec's enum values, exactly).
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "gzip" => Some(Self::Gzip),
            "deflate" => Some(Self::Deflate),
            "deflate-raw" => Some(Self::DeflateRaw),
            _ => None,
        }
    }

    /// Whether the deflate data carries the zlib header and Adler-32.
    fn zlib_header(self) -> bool {
        self == Self::Deflate
    }
}

/// Deflates `input` into `out`; with `finish`, also ends the deflate stream.
fn deflate(state: &mut Compress, input: &[u8], finish: bool, out: &mut Vec<u8>) -> Result<(), String> {
    let flush = if finish { FlushCompress::Finish } else { FlushCompress::None };
    let mut read = 0;
    loop {
        out.reserve(STEP);
        let (in_before, out_before) = (state.total_in(), state.total_out());
        let status = state.compress_vec(&input[read..], out, flush).map_err(|error| error.to_string())?;
        let used = usize::try_from(state.total_in() - in_before).map_err(|error| error.to_string())?;
        read += used;
        let full = out.len() == out.capacity();
        if finish && status == Status::StreamEnd {
            return Ok(());
        }
        if !finish && read == input.len() && !full {
            return Ok(());
        }
        if used == 0 && state.total_out() == out_before && !full {
            return Err("the compressor made no progress".into());
        }
    }
}

/// Inflates `input` into `out`: how much of `input` it read, and whether the
/// compressed data ended there.
fn inflate(state: &mut Decompress, input: &[u8], out: &mut Vec<u8>) -> Result<(usize, bool), String> {
    let mut read = 0;
    loop {
        out.reserve(STEP);
        let (in_before, out_before) = (state.total_in(), state.total_out());
        let status = state
            .decompress_vec(&input[read..], out, FlushDecompress::None)
            .map_err(|error| format!("The compressed data is invalid: {error}"))?;
        let used = usize::try_from(state.total_in() - in_before).map_err(|error| error.to_string())?;
        read += used;
        if status == Status::StreamEnd {
            return Ok((read, true));
        }
        let full = out.len() == out.capacity();
        if read == input.len() && !full {
            return Ok((read, false));
        }
        if used == 0 && state.total_out() == out_before && !full {
            return Err("The compressed data is invalid.".into());
        }
    }
}

/// The length of the gzip member header `bytes` starts with, `None` while
/// it is incomplete; an error as soon as it cannot be one.
fn gzip_header_len(bytes: &[u8]) -> Result<Option<usize>, String> {
    let wrong = || "The gzip header is invalid.".to_owned();
    if bytes.iter().zip(GZIP_MAGIC).any(|(byte, magic)| *byte != magic) {
        return Err(wrong());
    }
    if bytes.len() < GZIP_HEADER.len() {
        return Ok(None);
    }
    let flags = bytes[3];
    if bytes[2] != GZIP_DEFLATE || flags & FRESERVED != 0 {
        return Err(wrong());
    }
    let mut at = GZIP_HEADER.len();
    if flags & FEXTRA != 0 {
        let Some(&[low, high]) = bytes.get(at..at + 2) else {
            return Ok(None);
        };
        at += 2 + usize::from(u16::from_le_bytes([low, high]));
        if bytes.len() < at {
            return Ok(None);
        }
    }
    for flag in [FNAME, FCOMMENT] {
        if flags & flag != 0 {
            match bytes[at..].iter().position(|byte| *byte == 0) {
                Some(end) => at += end + 1,
                None => return Ok(None),
            }
        }
    }
    if flags & FHCRC != 0 {
        let Some(&[low, high]) = bytes.get(at..at + 2) else {
            return Ok(None);
        };
        let mut crc = Crc::new();
        crc.update(&bytes[..at]);
        if crc.sum() & 0xffff != u32::from(u16::from_le_bytes([low, high])) {
            return Err(wrong());
        }
        at += 2;
    }
    Ok(Some(at))
}

struct Encoder {
    deflate: Compress,
    /// The CRC-32 of the input so far, for a gzip trailer.
    gzip: Option<Crc>,
    header_written: bool,
}

impl Encoder {
    fn new(format: Format) -> Self {
        Self {
            deflate: Compress::new(Level::default(), format.zlib_header()),
            gzip: (format == Format::Gzip).then(Crc::new),
            header_written: false,
        }
    }

    fn header(&mut self, out: &mut Vec<u8>) {
        if self.gzip.is_some() && !self.header_written {
            out.extend_from_slice(&GZIP_HEADER);
        }
        self.header_written = true;
    }

    fn push(&mut self, input: &[u8], out: &mut Vec<u8>) -> Result<(), String> {
        if input.is_empty() {
            return Ok(());
        }
        self.header(out);
        if let Some(crc) = &mut self.gzip {
            crc.update(input);
        }
        deflate(&mut self.deflate, input, false, out)
    }

    fn finish(&mut self, out: &mut Vec<u8>) -> Result<(), String> {
        self.header(out);
        deflate(&mut self.deflate, &[], true, out)?;
        if let Some(crc) = &self.gzip {
            out.extend_from_slice(&crc.sum().to_le_bytes());
            out.extend_from_slice(&crc.amount().to_le_bytes());
        }
        Ok(())
    }
}

enum Stage {
    /// The gzip header's bytes so far.
    Header(Vec<u8>),
    Body,
    /// The gzip trailer's bytes so far.
    Trailer(Vec<u8>),
    Done,
}

struct Decoder {
    gzip: bool,
    inflate: Decompress,
    stage: Stage,
    /// The CRC-32 of the output, checked against the gzip trailer.
    crc: Crc,
}

impl Decoder {
    fn new(format: Format) -> Self {
        let gzip = format == Format::Gzip;
        Self {
            gzip,
            inflate: Decompress::new(format.zlib_header()),
            stage: if gzip { Stage::Header(Vec::new()) } else { Stage::Body },
            crc: Crc::new(),
        }
    }

    fn push(&mut self, mut input: &[u8], out: &mut Vec<u8>) -> Result<(), String> {
        while !input.is_empty() {
            let next = match &mut self.stage {
                Stage::Header(seen) => {
                    let before = seen.len();
                    seen.extend_from_slice(input);
                    let Some(len) = gzip_header_len(seen)? else {
                        return Ok(());
                    };
                    input = &input[len - before..];
                    Stage::Body
                }
                Stage::Body => {
                    let start = out.len();
                    let (read, ended) = inflate(&mut self.inflate, input, out)?;
                    if self.gzip {
                        self.crc.update(&out[start..]);
                    }
                    input = &input[read..];
                    if !ended {
                        return Ok(());
                    }
                    if self.gzip { Stage::Trailer(Vec::new()) } else { Stage::Done }
                }
                Stage::Trailer(seen) => {
                    let take = (GZIP_TRAILER_LEN - seen.len()).min(input.len());
                    seen.extend_from_slice(&input[..take]);
                    input = &input[take..];
                    if seen.len() < GZIP_TRAILER_LEN {
                        return Ok(());
                    }
                    let crc = u32::from_le_bytes([seen[0], seen[1], seen[2], seen[3]]);
                    let size = u32::from_le_bytes([seen[4], seen[5], seen[6], seen[7]]);
                    if crc != self.crc.sum() || size != self.crc.amount() {
                        return Err("The gzip trailer does not match the decompressed data.".into());
                    }
                    Stage::Done
                }
                Stage::Done => return Err("Junk found after end of compressed data.".into()),
            };
            self.stage = next;
        }
        Ok(())
    }

    fn finish(&mut self) -> Result<(), String> {
        match self.stage {
            Stage::Done => Ok(()),
            _ => Err("The compressed data ended unexpectedly.".into()),
        }
    }
}

enum Coder {
    Encode(Encoder),
    Decode(Decoder),
}

/// One stream's encoder or decoder (`Compression.open`).
#[class]
pub struct CompressionCodec {
    /// `None` after `finish` or a failure.
    coder: Option<Coder>,
}

impl CompressionCodec {
    fn run(&mut self, input: &[u8], finish: bool) -> Result<Vec<u8>, String> {
        let mut coder = self.coder.take().ok_or("The stream has already ended.")?;
        let mut out = Vec::new();
        match &mut coder {
            Coder::Encode(encoder) => {
                encoder.push(input, &mut out)?;
                if finish {
                    encoder.finish(&mut out)?;
                }
            }
            Coder::Decode(decoder) => {
                decoder.push(input, &mut out)?;
                if finish {
                    decoder.finish()?;
                }
            }
        }
        if !finish {
            self.coder = Some(coder);
        }
        Ok(out)
    }
}

#[class]
impl CompressionCodec {
    /// Codes the next chunk: what it yields now, possibly nothing. A
    /// `TypeError` for data that cannot be decompressed; the codec is spent
    /// after it.
    pub fn push(&mut self, chunk: Vec<u8>) -> Result<Vec<u8>, JsError> {
        self.run(&chunk, false).map_err(JsError::Type)
    }

    /// Ends the stream: the rest of the output (an encoder's last block and
    /// the gzip trailer). A decoder whose input stopped before the end of the
    /// compressed data throws a `TypeError`.
    pub fn finish(&mut self) -> Result<Vec<u8>, JsError> {
        self.run(&[], true).map_err(JsError::Type)
    }
}

/// Opens the codecs `src/host/compression.ts` streams through.
#[module]
pub struct Compression;

#[module]
impl Compression {
    /// An encoder (`compress`) or decoder of `format` (`"gzip"`, `"deflate"`
    /// or `"deflate-raw"`); a `TypeError` for any other format.
    pub fn open(format: String, compress: bool) -> Result<CompressionCodec, JsError> {
        let parsed = Format::parse(&format)
            .ok_or_else(|| JsError::Type(format!("Unsupported compression format: '{format}'")))?;
        let coder = if compress { Coder::Encode(Encoder::new(parsed)) } else { Coder::Decode(Decoder::new(parsed)) };
        Ok(CompressionCodec { coder: Some(coder) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codec(format: &str, compress: bool) -> CompressionCodec {
        let Ok(codec) = Compression::open(format.to_owned(), compress) else {
            panic!("{format} opens");
        };
        codec
    }

    /// Codes `chunks` in turn and finishes.
    fn code(format: &str, compress: bool, chunks: &[&[u8]]) -> Result<Vec<u8>, String> {
        let mut codec = codec(format, compress);
        let mut out = Vec::new();
        for chunk in chunks {
            out.extend(codec.run(chunk, false)?);
        }
        out.extend(codec.run(&[], true)?);
        Ok(out)
    }

    fn sample() -> Vec<u8> {
        (0..200_000u32).map(|i| (i % 251) as u8 ^ (i / 997) as u8).collect()
    }

    #[test]
    fn round_trips_every_format_in_any_chunking() {
        let data = sample();
        for format in ["gzip", "deflate", "deflate-raw"] {
            let packed = code(format, true, &[&data[..1], &data[1..70_000], &data[70_000..]]).unwrap();
            let pieces: Vec<&[u8]> = packed.chunks(7).collect();
            assert_eq!(code(format, false, &pieces).unwrap(), data, "{format} in 7-byte pieces");
            assert_eq!(code(format, false, &[&packed]).unwrap(), data, "{format} whole");
        }
    }

    #[test]
    fn empty_input_compresses_to_a_valid_stream() {
        for format in ["gzip", "deflate", "deflate-raw"] {
            let packed = code(format, true, &[]).unwrap();
            assert!(!packed.is_empty());
            assert_eq!(code(format, false, &[&packed]).unwrap(), Vec::<u8>::new());
        }
    }

    #[test]
    fn decoding_refuses_empty_truncated_corrupt_and_trailing_input() {
        let data = sample();
        for format in ["gzip", "deflate", "deflate-raw"] {
            let packed = code(format, true, &[&data]).unwrap();
            assert!(code(format, false, &[]).is_err(), "{format} empty");
            assert!(code(format, false, &[&packed[..packed.len() - 1]]).is_err(), "{format} truncated");
            assert!(code(format, false, &[&packed, &[1, 2, 3]]).is_err(), "{format} trailing chunk");
            let mut joined = packed.clone();
            joined.push(0);
            assert!(code(format, false, &[&joined]).is_err(), "{format} trailing byte");
        }
        assert!(code("gzip", false, &[b"not gzip at all"]).is_err());
        assert!(code("deflate", false, &[&[0x78, 0x9c, 0xff, 0xff, 0xff]]).is_err());
    }

    #[test]
    fn gzip_checks_the_trailer() {
        let mut packed = code("gzip", true, &[b"hello"]).unwrap();
        let at = packed.len() - 8;
        packed[at] ^= 1;
        assert!(code("gzip", false, &[&packed]).is_err());
    }

    #[test]
    fn gzip_reads_every_optional_header_field() {
        let body = code("deflate-raw", true, &[b"hello"]).unwrap();
        let mut member = vec![0x1f, 0x8b, 8, FEXTRA | FNAME | FCOMMENT | FHCRC, 0, 0, 0, 0, 0, 3];
        member.extend_from_slice(&[3, 0, b'a', b'b', b'c']);
        member.extend_from_slice(b"name.txt\0a comment\0");
        let mut crc = Crc::new();
        crc.update(&member);
        member.extend_from_slice(&((crc.sum() & 0xffff) as u16).to_le_bytes());
        member.extend_from_slice(&body);
        let mut data = Crc::new();
        data.update(b"hello");
        member.extend_from_slice(&data.sum().to_le_bytes());
        member.extend_from_slice(&data.amount().to_le_bytes());
        let pieces: Vec<&[u8]> = member.chunks(1).collect();
        assert_eq!(code("gzip", false, &pieces).unwrap(), b"hello");
    }

    #[test]
    fn a_spent_codec_refuses_input() {
        let mut decoder = codec("gzip", false);
        assert!(decoder.run(b"xx", false).is_err());
        assert!(decoder.run(&[], true).is_err());
        assert!(Compression::open("br".into(), true).is_err());
    }
}

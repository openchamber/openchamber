"""Optional exact RGB rectangle experiment; full frames are the fallback."""

import base64
import ctypes as c
import hashlib
from functools import lru_cache
import sys
import zlib


class Image(c.Structure):
    _fields_ = [("opaque", c.c_void_p), ("version", c.c_uint32), ("width", c.c_uint32),
                ("height", c.c_uint32), ("format", c.c_uint32), ("flags", c.c_uint32),
                ("colors", c.c_uint32), ("error", c.c_uint32), ("message", c.c_char * 64)]


@lru_cache(maxsize=1)
def png():
    path = "libpng16.so.16" if sys.platform == "linux" else "/opt/homebrew/lib/libpng16.16.dylib"
    lib = c.CDLL(path)
    lib.png_image_begin_read_from_memory.argtypes = [c.POINTER(Image), c.c_void_p, c.c_size_t]
    lib.png_image_finish_read.argtypes = [c.POINTER(Image), c.c_void_p, c.c_void_p, c.c_int32, c.c_void_p]
    lib.png_image_free.argtypes = [c.POINTER(Image)]
    lib.png_image_write_to_memory.argtypes = [c.POINTER(Image), c.c_void_p, c.POINTER(c.c_size_t),
                                             c.c_int, c.c_void_p, c.c_int32, c.c_void_p]
    return lib


def digest(data):
    return hashlib.sha256(data).hexdigest()


def pixel_digest(width, height, data):
    prefix = width.to_bytes(4, "big") + height.to_bytes(4, "big")
    value = hashlib.sha256(prefix)
    value.update(data)
    return value.hexdigest()


def decode(data):
    image = Image(version=1)
    library = png()
    if not library.png_image_begin_read_from_memory(c.byref(image), data, len(data)):
        raise ValueError("invalid PNG frame")
    try:
        w, h = image.width, image.height
        if not 0 < w*h <= 4096*2160:
            raise ValueError("unsupported frame dimensions")
        image.format = 2  # RGB
        result = c.create_string_buffer(w*h*3)
        if not library.png_image_finish_read(c.byref(image), None, result, 0, None):
            raise ValueError("could not read frame pixels")
        return w, h, result.raw
    finally:
        library.png_image_free(c.byref(image))


def encode(width, height, pixels):
    image = Image(version=1, width=width, height=height, format=2)
    library = png()
    size = c.c_size_t()
    if not library.png_image_write_to_memory(c.byref(image), None, c.byref(size), 0, pixels, 0, None):
        raise ValueError("could not size restored PNG")
    output = c.create_string_buffer(size.value)
    if not library.png_image_write_to_memory(c.byref(image), output, c.byref(size), 0, pixels, 0, None):
        raise ValueError("could not encode restored PNG")
    return output.raw[:size.value]


def create(previous, current):
    w, h, old = decode(previous)
    nw, nh, new = decode(current)
    if (w, h) != (nw, nh):
        return None
    stride = w*3
    left, top, right, bottom = stride, h, 0, 0
    for y in range(h):
        offset = y*stride
        a, b = old[offset:offset+stride], new[offset:offset+stride]
        if a == b:
            continue
        first = next(i for i in range(stride) if a[i] != b[i])
        last = next(i for i in range(stride-1, -1, -1) if a[i] != b[i])
        left, right = min(left, first//3*3), max(right, (last//3+1)*3)
        top, bottom = min(top, y), y+1
    if not bottom:
        return None
    raw = b"".join(new[y*stride+left:y*stride+right] for y in range(top,bottom))
    blob = zlib.compress(raw)
    if len(blob) + 512 >= len(current):
        return None
    return {"box": [left, top, right, bottom], "width": w, "height": h,
            "pixels": pixel_digest(w, h, new), "base": pixel_digest(w, h, old),
            "blob": base64.b64encode(blob).decode("ascii")}


def restore(previous, rectangle):
    w, h, pixels = decode(previous)
    if (w, h) != (rectangle["width"], rectangle["height"]):
        raise ValueError("frame base dimensions changed")
    if pixel_digest(w, h, pixels) != rectangle["base"]:
        raise ValueError("frame base pixels changed")
    left, top, right, bottom = rectangle["box"]
    if not 0 <= left < right <= w*3 or not 0 <= top < bottom <= h or left % 3 or right % 3:
        raise ValueError("invalid rectangle")
    stride, span = w*3, right-left
    decoder = zlib.decompressobj()
    expected = span*(bottom-top)
    try:
        raw = decoder.decompress(base64.b64decode(rectangle["blob"], validate=True), expected+1)
    except zlib.error as error:
        raise ValueError("invalid compressed frame rectangle") from error
    if len(raw) != expected or not decoder.eof or decoder.unused_data:
        raise ValueError("invalid rectangle size")
    restored = bytearray(pixels)
    for index, y in enumerate(range(top,bottom)):
        restored[y*stride+left:y*stride+right] = raw[index*span:(index+1)*span]
    if pixel_digest(w, h, restored) != rectangle["pixels"]:
        raise ValueError("restored pixels differ from the remote frame")
    return encode(w, h, bytes(restored))

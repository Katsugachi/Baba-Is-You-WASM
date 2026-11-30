"""Extract required UI images from Base Files/Assets.dat (Chowdren archive)."""

import os
import struct
import zlib

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ASSETS_DAT = os.path.join(REPO_ROOT, 'Base Files', 'Assets.dat')
OUT_DIR = os.path.join(REPO_ROOT, 'web', 'assets')

TARGETS = {
    'transition_blob.png': 1,
    'press_any_key.png': 585,
    'title.png': 1824,
    'title_bg_0.png': 988,
    'title_bg_1.png': 989,
    'title_bg_2.png': 990,
}

# Exact 36x120 tall hand-drawn BABA IS YOU title logo letters (7 letters x 3 wiggle frames)
TITLE_LOGO_LETTERS = [
    ('B', [77, 114, 3086]),
    ('A', [211, 582, 3088]),
    ('I', [803, 902, 3087]),
    ('S', [906, 908, 3089]),
    ('Y', [583, 592, 595]),
    ('O', [596, 597, 605]),
    ('U', [608, 609, 610]),
]

# Exact 8x24 hand-drawn Baba Is You bitmap font glyphs in Base Files/Assets.dat
FONT_GLYPHS = [
    ('A', 2269), ('B', 769), ('C', 1490), ('D', 1491), ('E', 18), ('F', 403),
    ('G', 404), ('H', 141), ('I', 109), ('J', 405), ('K', 1438), ('L', 407),
    ('M', 409), ('N', 408), ('O', 410), ('P', 411), ('Q', 412), ('R', 413),
    ('S', 414), ('T', 415), ('U', 416), ('V', 417), ('W', 418), ('X', 419),
    ('Y', 420), ('Z', 421), ('0', 58), ('1', 423), ('2', 424), ('3', 425),
    ('4', 427), ('5', 428), ('6', 429), ('7', 430), ('8', 431), ('9', 432),
    ('.', 433), ('-', 434), ('?', 435), ('!', 436), (',', 437), ("'", 438),
    (':', 439), (';', 581), ('&', 601), ('%', 602), ('(', 637), (')', 713),
    ('/', 639), ('+', 1605), ('*', 3180), ('<', 226), ('>', 50), ('_', 41),
    ('"', 3110), ('|', 3183),
]


def lz4_decompress_block(src):
    out = bytearray()
    i = 0
    n = len(src)
    while i < n:
        token = src[i]
        i += 1
        lit = token >> 4
        if lit == 15:
            while i < n:
                b = src[i]
                i += 1
                lit += b
                if b != 255:
                    break
        out.extend(src[i:i + lit])
        i += lit
        if i >= n:
            break
        off = src[i] | (src[i + 1] << 8)
        i += 2
        mlen = (token & 15) + 4
        if (token & 15) == 15:
            while i < n:
                b = src[i]
                i += 1
                mlen += b
                if b != 255:
                    break
        start = len(out) - off
        for k in range(mlen):
            out.append(out[start + k])
    return bytes(out)


def decode_chowdren_image(blob):
    w, h = struct.unpack_from('<hh', blob, 0)
    total_comp = struct.unpack_from('<I', blob, 13)[0]
    pos = 17
    end = 17 + total_comp
    out = bytearray()
    while pos < end and pos + 4 <= len(blob):
        blen = struct.unpack_from('<I', blob, pos)[0]
        pos += 4
        out.extend(lz4_decompress_block(blob[pos:pos + blen]))
        pos += blen
    if len(out) != w * h * 4:
        raise ValueError(f'decoded size {len(out)} != expected {w * h * 4}')
    return w, h, bytes(out)


def png_chunk(tag, payload):
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack('>I', len(payload)) + tag + payload + struct.pack('>I', crc)


def encode_rgba_png(w, h, rgba):
    stride = w * 4
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        rows.extend(rgba[y * stride:(y + 1) * stride])
    ihdr = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(rows), 9)
    return (
        b'\x89PNG\r\n\x1a\n'
        + png_chunk(b'IHDR', ihdr)
        + png_chunk(b'IDAT', idat)
        + png_chunk(b'IEND', b'')
    )


def main():
    with open(ASSETS_DAT, 'rb') as fh:
        data = fh.read()
    os.makedirs(OUT_DIR, exist_ok=True)
    for filename, index in TARGETS.items():
        off, length = struct.unpack_from('<II', data, index * 8)
        w, h, rgba = decode_chowdren_image(data[off:off + length])
        out_path = os.path.join(OUT_DIR, filename)
        with open(out_path, 'wb') as out:
            out.write(encode_rgba_png(w, h, rgba))
        print(f'Extracted {filename} ({w}x{h}) from Assets.dat[{index}]')

    # Pack 8x24 hand-drawn Baba bitmap font into a single horizontal strip PNG
    gw, gh = 8, 24
    strip_w = gw * len(FONT_GLYPHS)
    strip = bytearray(strip_w * gh * 4)
    for col, (ch, index) in enumerate(FONT_GLYPHS):
        off, length = struct.unpack_from('<II', data, index * 8)
        w, h, rgba = decode_chowdren_image(data[off:off + length])
        if (w, h) != (gw, gh):
            raise ValueError(f'Font glyph {ch!r} ({index}) has unexpected size {w}x{h}')
        for y in range(gh):
            src_row = y * gw * 4
            dst_row = (y * strip_w + col * gw) * 4
            strip[dst_row:dst_row + gw * 4] = rgba[src_row:src_row + gw * 4]
    font_path = os.path.join(OUT_DIR, 'baba_font.png')
    with open(font_path, 'wb') as out:
        out.write(encode_rgba_png(strip_w, gh, bytes(strip)))
    print(f'Extracted baba_font.png ({strip_w}x{gh}, {len(FONT_GLYPHS)} glyphs)')

    # Pack 36x120 hand-drawn BABA IS YOU title logo letters (7 cols x 3 animation rows)
    lw, lh = 36, 120
    logo_w = lw * len(TITLE_LOGO_LETTERS)
    logo_h = lh * 3
    logo = bytearray(logo_w * logo_h * 4)
    for col, (ch, frames) in enumerate(TITLE_LOGO_LETTERS):
        for row, index in enumerate(frames):
            off, length = struct.unpack_from('<II', data, index * 8)
            w, h, rgba = decode_chowdren_image(data[off:off + length])
            if (w, h) != (lw, lh):
                raise ValueError(f'Title letter {ch!r} ({index}) has unexpected size {w}x{h}')
            for y in range(lh):
                src_row = y * lw * 4
                dst_row = ((row * lh + y) * logo_w + col * lw) * 4
                logo[dst_row:dst_row + lw * 4] = rgba[src_row:src_row + lw * 4]
    logo_path = os.path.join(OUT_DIR, 'title_logo.png')
    with open(logo_path, 'wb') as out:
        out.write(encode_rgba_png(logo_w, logo_h, bytes(logo)))
    print(f'Extracted title_logo.png ({logo_w}x{logo_h}, {len(TITLE_LOGO_LETTERS)} letters x 3 frames)')


if __name__ == '__main__':
    main()

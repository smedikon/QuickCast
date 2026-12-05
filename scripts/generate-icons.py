#!/usr/bin/env python3
"""Generate QuickCast Console-themed icons (graphite rounded square + optical tally record glyph)."""

import math
import os
import struct
import zlib

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD_DIR = os.path.join(ROOT_DIR, "build")
ASSETS_DIR = os.path.join(ROOT_DIR, "src", "assets")

# Console (graphite) design tokens (matches DESIGN.md)
GRAPHITE_TOP = (0x1E, 0x22, 0x2A)    # #1E222A --color-paper-hover
GRAPHITE_BOT = (0x0F, 0x11, 0x15)    # #0F1115 --color-paper
BORDER_RIM = (0x4B, 0x50, 0x5B)      # #4B505B --color-rule-2
RETICLE_RING = (0xEF, 0xF1, 0xF5)    # #EFF1F5 --color-ink
TALLY_RED = (0xEF, 0x44, 0x44)       # #EF4444 --color-tally-dot


def encode_png(width, height, rgba_bytes):
    """Encode raw RGBA bytes into a valid PNG byte stream."""
    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # Filter type 0 (None)
        start = y * stride
        raw_rows.extend(rgba_bytes[start : start + stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", idat)
        + chunk(b"IEND", b"")
    )


def sdf_rounded_rect(px, py, half_w, half_h, radius):
    """Signed distance to centered rounded rectangle (negative inside)."""
    qx = abs(px) - (half_w - radius)
    qy = abs(py) - (half_h - radius)
    dx = max(qx, 0.0)
    dy = max(qy, 0.0)
    return math.hypot(dx, dy) + min(max(qx, qy), 0.0) - radius


def lerp(a, b, t):
    return a + (b - a) * t


def render_icon(size):
    """Render an anti-aliased RGBA icon at size x size using 4x4 supersampling."""
    ss = 4
    buf = bytearray(size * size * 4)
    center = size * 0.5
    pad = size * 0.06
    half_box = size * 0.5 - pad
    corner_r = size * 0.22
    dot_r = size * 0.205
    ring_inner = size * 0.285
    ring_outer = size * 0.325
    edge_px = 0.85

    for y in range(size):
        for x in range(size):
            r_acc = 0.0
            g_acc = 0.0
            b_acc = 0.0
            a_acc = 0.0

            for sy in range(ss):
                for sx in range(ss):
                    fx = x + (sx + 0.5) / ss - center
                    fy = y + (sy + 0.5) / ss - center

                    d_box = sdf_rounded_rect(fx, fy, half_box, half_box, corner_r)
                    if d_box >= edge_px:
                        continue

                    # Coverage of rounded square
                    cov_box = min(1.0, max(0.0, 0.5 - d_box / (2.0 * edge_px)))

                    # Stepped graphite vertical surface
                    v_t = min(1.0, max(0.0, (fy + half_box) / (2.0 * half_box)))
                    base_r = lerp(GRAPHITE_TOP[0], GRAPHITE_BOT[0], v_t * 0.75)
                    base_g = lerp(GRAPHITE_TOP[1], GRAPHITE_BOT[1], v_t * 0.75)
                    base_b = lerp(GRAPHITE_TOP[2], GRAPHITE_BOT[2], v_t * 0.75)

                    # Crisp 1px-equivalent outer bezel rim
                    if -size * 0.055 <= d_box <= 0.0:
                        rim_t = 1.0 - abs(d_box) / (size * 0.055)
                        base_r = lerp(base_r, BORDER_RIM[0], rim_t * 0.85)
                        base_g = lerp(base_g, BORDER_RIM[1], rim_t * 0.85)
                        base_b = lerp(base_b, BORDER_RIM[2], rim_t * 0.85)

                    dist = math.hypot(fx, fy)

                    # Centered optical tally record circle
                    d_dot = dist - dot_r
                    cov_dot = min(1.0, max(0.0, 0.5 - d_dot / (2.0 * edge_px)))

                    # Precision outer reticle ring around the tally dot
                    d_ring = max(ring_inner - dist, dist - ring_outer)
                    cov_ring = min(1.0, max(0.0, 0.5 - d_ring / (2.0 * edge_px))) * 0.65

                    pr = lerp(base_r, RETICLE_RING[0], cov_ring)
                    pg = lerp(base_g, RETICLE_RING[1], cov_ring)
                    pb = lerp(base_b, RETICLE_RING[2], cov_ring)

                    pr = lerp(pr, TALLY_RED[0], cov_dot)
                    pg = lerp(pg, TALLY_RED[1], cov_dot)
                    pb = lerp(pb, TALLY_RED[2], cov_dot)

                    r_acc += pr * cov_box
                    g_acc += pg * cov_box
                    b_acc += pb * cov_box
                    a_acc += cov_box

            samples = ss * ss
            idx = (y * size + x) * 4
            if a_acc > 0.001:
                buf[idx] = min(255, int(round(r_acc / a_acc)))
                buf[idx + 1] = min(255, int(round(g_acc / a_acc)))
                buf[idx + 2] = min(255, int(round(b_acc / a_acc)))
                buf[idx + 3] = min(255, int(round((a_acc / samples) * 255.0)))
            else:
                buf[idx : idx + 4] = b"\x00\x00\x00\x00"

    return bytes(buf)


def build_ico(png_frames):
    """Build a multi-resolution PNG-encoded Windows ICO file."""
    count = len(png_frames)
    header = struct.pack("<HHH", 0, 1, count)
    entries = bytearray()
    payload = bytearray()
    offset = 6 + count * 16

    for size, png_bytes in png_frames:
        w_byte = 0 if size >= 256 else size
        h_byte = 0 if size >= 256 else size
        entries.extend(
            struct.pack(
                "<BBBBHHII",
                w_byte,
                h_byte,
                0,
                0,
                1,
                32,
                len(png_bytes),
                offset,
            )
        )
        payload.extend(png_bytes)
        offset += len(png_bytes)

    return header + bytes(entries) + bytes(payload)


def main():
    os.makedirs(BUILD_DIR, exist_ok=True)
    os.makedirs(ASSETS_DIR, exist_ok=True)

    ico_sizes = [16, 32, 48, 64, 128, 256]
    frames = []
    for sz in ico_sizes:
        rgba = render_icon(sz)
        png = encode_png(sz, sz, rgba)
        frames.append((sz, png))
        if sz == 256:
            with open(os.path.join(BUILD_DIR, "icon.png"), "wb") as f:
                f.write(png)
            with open(os.path.join(ASSETS_DIR, "icon.png"), "wb") as f:
                f.write(png)
        if sz == 32:
            with open(os.path.join(ASSETS_DIR, "tray-icon.png"), "wb") as f:
                f.write(png)

    ico_bytes = build_ico(frames)
    ico_path = os.path.join(BUILD_DIR, "icon.ico")
    with open(ico_path, "wb") as f:
        f.write(ico_bytes)

    print(f"Generated icons in {BUILD_DIR} and {ASSETS_DIR} (icon.ico: {len(ico_bytes)} bytes)")


if __name__ == "__main__":
    main()

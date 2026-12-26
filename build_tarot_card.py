import colorsys
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat

# ==============================================================================
# CARD TEMPLATE CONFIGURATION (Calibrated to your 300x480 px tarot card asset)
# ==============================================================================
STYLE = {
    "card_width": 300,
    "card_height": 480,
    "supersample": 2,  # Renders at 600x960 internally for anti-aliased edges, then downscales to 300x480

    # Color mode:
    #   "auto_contrast" -> shifts hue 180° from the generated image while keeping your template's contrast ratios
    #   "fixed"         -> locks to the exact hex colors sampled from your uploaded card below
    "color_mode": "auto_contrast",

    # Exact colors sampled from your uploaded template
    "outer_rim_hex": "#F5EED8",     # Cream outer card edge
    "gap_bg_hex": "#1B1438",        # Deep navy band between outer rim and inner hairline
    "inner_border_hex": "#E8D59E",  # Warm gold inner hairline border
    "bg_hex": "#462C7A",            # Main purple card body
    "banner_bg_hex": "#1E153A",     # Bottom title pill background
    "text_hex": "#F5EED8",          # Cream/gold title & numeral text

    # Exact geometry measured from your 300x480 card
    "card_corner_radius": 16,
    "outer_rim_width": 8,           # Thickness of the cream outer border band
    "inner_border_inset": 13,       # Distance from card edge to gold hairline
    "inner_border_radius": 10,
    "inner_border_width": 1.5,

    # Top Roman numeral & horizontal rule
    "numeral_y": 24,
    "numeral_font_size": 12,
    "divider_y": 55,
    "divider_inset_x": 40,
    "divider_width": 1.5,

    # Center artwork window (fits cleanly between top divider and bottom banner)
    "art_x": 24,
    "art_y": 68,
    "art_bottom_margin": 84,        # Leaves clean margin above the bottom title pill
    "art_corner_radius": 6,

    # Bottom title banner pill
    "banner_x": 24,
    "banner_height": 48,
    "banner_bottom_margin": 24,
    "banner_radius": 8,
    "title_font_size": 14,
    "title_letter_spacing": 1.5,

    # Font paths (update if your tarot-desktop repo bundles a specific .ttf/.otf)
    "title_font_path": "/System/Library/Fonts/Supplemental/Cinzel-Regular.ttf",
    "numeral_font_path": "/System/Library/Fonts/Supplemental/Georgia.ttf",
}


def hex_to_rgb(hex_str: str) -> tuple[int, int, int]:
    hex_str = hex_str.lstrip("#")
    return tuple(int(hex_str[i : i + 2], 16) for i in (0, 2, 4))


def get_palette(img: Image.Image, cfg: dict):
    """Returns (bg_rgb, gap_rgb, banner_rgb, outer_rim_rgb, inner_border_rgb, text_rgb)."""
    if cfg["color_mode"] == "fixed":
        return (
            hex_to_rgb(cfg["bg_hex"]),
            hex_to_rgb(cfg["gap_bg_hex"]),
            hex_to_rgb(cfg["banner_bg_hex"]),
            hex_to_rgb(cfg["outer_rim_hex"]),
            hex_to_rgb(cfg["inner_border_hex"]),
            hex_to_rgb(cfg["text_hex"]),
        )

    # Auto-contrast mode: shifts hue 180° from the artwork's average color
    sample = img.resize((64, 64)).convert("RGB")
    avg_r, avg_g, avg_b = [int(v) for v in ImageStat.Stat(sample).mean]
    h, s, _ = colorsys.rgb_to_hsv(avg_r / 255.0, avg_g / 255.0, avg_b / 255.0)

    comp_h = (h + 0.5) % 1.0
    sat = max(0.45, min(0.75, s))

    bg = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(comp_h, sat, 0.28))
    gap = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(comp_h, min(0.85, sat + 0.1), 0.12))
    banner = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(comp_h, min(0.85, sat + 0.1), 0.15))
    outer_rim = tuple(int(c * 255) for c in colorsys.hsv_to_rgb((comp_h + 0.06) % 1.0, 0.14, 0.96))
    inner_border = tuple(int(c * 255) for c in colorsys.hsv_to_rgb((comp_h + 0.06) % 1.0, 0.32, 0.91))
    return bg, gap, banner, outer_rim, inner_border, outer_rim


def load_font(preferred_path: str, size: int) -> ImageFont.FreeTypeFont:
    fallbacks = [
        preferred_path,
        "/System/Library/Fonts/Supplemental/Cinzel-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Palatino.ttc",
        "/System/Library/Fonts/Supplemental/Georgia.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for path in fallbacks:
        if path and Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_tracked_text(
    draw: ImageDraw.ImageDraw,
    center_x: float,
    y: float,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple,
    tracking: float,
):
    """Draws horizontally centered text with custom letter-spacing."""
    if not text:
        return
    glyph_widths = [draw.textbbox((0, 0), ch, font=font)[2] for ch in text]
    total_w = sum(glyph_widths) + tracking * max(0, len(text) - 1)
    cursor_x = center_x - (total_w / 2.0)
    for ch, gw in zip(text, glyph_widths):
        draw.text((cursor_x, y), ch, font=font, fill=fill)
        cursor_x += gw + tracking


def build_tarot_card(
    raw_image_path: str,
    title: str,
    numeral: str,
    output_path: str,
    overrides: dict | None = None,
):
    cfg = {**STYLE, **(overrides or {})}
    S = cfg["supersample"]
    W, H = cfg["card_width"] * S, cfg["card_height"] * S

    art = Image.open(raw_image_path).convert("RGB")
    bg_rgb, gap_rgb, banner_rgb, outer_rim_rgb, inner_border_rgb, text_rgb = get_palette(art, cfg)

    # Transparent base canvas so outer card corners stay clean
    card = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    body = Image.new("RGBA", (W, H), (*bg_rgb, 255))
    draw = ImageDraw.Draw(body)

    # 1. Two-tone outer cream rim -> dark gap band -> gold inner hairline -> main card field
    rim_w = int(cfg["outer_rim_width"] * S)
    ii = int(cfg["inner_border_inset"] * S)

    draw.rounded_rectangle(
        [0, 0, W, H],
        radius=int(cfg["card_corner_radius"] * S),
        fill=(*outer_rim_rgb, 255),
    )
    draw.rounded_rectangle(
        [rim_w, rim_w, W - rim_w, H - rim_w],
        radius=max(2, int((cfg["card_corner_radius"] - cfg["outer_rim_width"] * 0.5) * S)),
        fill=(*gap_rgb, 255),
    )
    draw.rounded_rectangle(
        [ii, ii, W - ii, H - ii],
        radius=int(cfg["inner_border_radius"] * S),
        fill=(*bg_rgb, 255),
        outline=(*inner_border_rgb, 255),
        width=max(1, int(round(cfg["inner_border_width"] * S))),
    )

    # 2. Top Roman numeral & horizontal divider rule
    if numeral.strip():
        num_font = load_font(cfg["numeral_font_path"], int(cfg["numeral_font_size"] * S))
        draw_tracked_text(
            draw,
            W / 2.0,
            cfg["numeral_y"] * S,
            numeral.upper(),
            num_font,
            (*text_rgb, 235),
            tracking=1.0 * S,
        )

    div_y = int(cfg["divider_y"] * S)
    div_x = int(cfg["divider_inset_x"] * S)
    draw.line(
        [(div_x, div_y), (W - div_x, div_y)],
        fill=(*inner_border_rgb, 150),
        width=max(1, int(round(cfg["divider_width"] * S))),
    )

    # 3. Center artwork window (aspect-fill crop)
    ax1, ay1 = int(cfg["art_x"] * S), int(cfg["art_y"] * S)
    ax2, ay2 = W - int(cfg["art_x"] * S), H - int(cfg["art_bottom_margin"] * S)
    tw, th = ax2 - ax1, ay2 - ay1

    src_ratio = art.width / art.height
    dst_ratio = tw / th
    if src_ratio > dst_ratio:
        new_h, new_w = th, int(th * src_ratio)
    else:
        new_w, new_h = tw, int(tw / src_ratio)

    art_resized = art.resize((new_w, new_h), Image.Resampling.LANCZOS)
    left, top = (new_w - tw) // 2, (new_h - th) // 2
    art_cropped = art_resized.crop((left, top, left + tw, top + th))

    art_mask = Image.new("L", (tw, th), 0)
    ImageDraw.Draw(art_mask).rounded_rectangle(
        [0, 0, tw, th], radius=int(cfg["art_corner_radius"] * S), fill=255
    )
    body.paste(art_cropped, (ax1, ay1), art_mask)

    # 4. Bottom title banner pill
    bx1 = int(cfg["banner_x"] * S)
    bx2 = W - int(cfg["banner_x"] * S)
    by2 = H - int(cfg["banner_bottom_margin"] * S)
    by1 = by2 - int(cfg["banner_height"] * S)

    draw.rounded_rectangle(
        [bx1, by1, bx2, by2],
        radius=int(cfg["banner_radius"] * S),
        fill=(*banner_rgb, 255),
    )

    # Centered card title with custom letter-spacing
    if title.strip():
        title_font = load_font(cfg["title_font_path"], int(cfg["title_font_size"] * S))
        t_bbox = draw.textbbox((0, 0), title.upper(), font=title_font)
        t_h = t_bbox[3] - t_bbox[1]
        ty = by1 + ((by2 - by1) - t_h) / 2.0 - (1.5 * S)
        draw_tracked_text(
            draw,
            W / 2.0,
            ty,
            title.upper(),
            title_font,
            (*text_rgb, 255),
            tracking=cfg["title_letter_spacing"] * S,
        )

    # Apply outer rounded card mask
    card_mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(card_mask).rounded_rectangle(
        [0, 0, W, H], radius=int(cfg["card_corner_radius"] * S), fill=255
    )
    card.paste(body, (0, 0), card_mask)

    # 5. Final supersampled Lanczos downscale to exact 300 x 480 px
    final = card.resize((cfg["card_width"], cfg["card_height"]), Image.Resampling.LANCZOS)
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    final.save(output_path, format="PNG")
    print(f"Built {cfg['card_width']}x{cfg['card_height']} card -> {output_path}")


if __name__ == "__main__":
    if len(sys.argv) < 5:
        print("Usage: python3 build_tarot_card.py <raw_img> <title> <numeral> <out_png> [optional_style.json]")
        sys.exit(1)

    extra = json.loads(Path(sys.argv[5]).read_text()) if len(sys.argv) >= 6 else None
    build_tarot_card(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], overrides=extra)

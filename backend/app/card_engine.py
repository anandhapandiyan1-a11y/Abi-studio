from __future__ import annotations

from io import BytesIO
from typing import Literal

import fitz
from PIL import Image, ImageDraw, ImageEnhance, ImageOps

DPI = 300
MM_PER_INCH = 25.4
CARD_WIDTH_MM = 85.6
CARD_HEIGHT_MM = 54.0
A4_WIDTH_MM = 210.0
A4_HEIGHT_MM = 297.0


def mm_to_pixels(mm: float) -> int:
    return round((mm / MM_PER_INCH) * DPI)


CARD_SIZE = (mm_to_pixels(CARD_WIDTH_MM), mm_to_pixels(CARD_HEIGHT_MM))
A4_SIZE = (mm_to_pixels(A4_WIDTH_MM), mm_to_pixels(A4_HEIGHT_MM))


def load_source(data: bytes, filename: str, page: int = 0) -> Image.Image:
    suffix = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if suffix == "pdf":
        try:
            document = fitz.open(stream=data, filetype="pdf")
            if document.page_count == 0:
                raise ValueError("PDF contains no pages")
            safe_page = max(0, min(page, document.page_count - 1))
            zoom = DPI / 72
            matrix = fitz.Matrix(zoom, zoom)
            pixmap = document.load_page(safe_page).get_pixmap(matrix=matrix, alpha=False)
            image = Image.open(BytesIO(pixmap.tobytes("png"))).convert("RGB")
            document.close()
            return image
        except Exception as exc:
            raise ValueError(f"Unable to read PDF: {exc}") from exc

    try:
        image = Image.open(BytesIO(data))
        image.load()
        return ImageOps.exif_transpose(image).convert("RGB")
    except Exception as exc:
        raise ValueError(f"Unsupported or invalid image: {exc}") from exc


def process_card(
    source: Image.Image,
    crop: tuple[int, int, int, int] | None,
    rotation: int = 0,
    brightness: float = 1.0,
    contrast: float = 1.0,
    sharpness: float = 1.0,
) -> Image.Image:
    image = source.copy()
    if crop:
        x, y, width, height = crop
        if width <= 0 or height <= 0:
            raise ValueError("Crop width and height must be positive")
        x = max(0, x)
        y = max(0, y)
        width = min(width, max(1, image.width - x))
        height = min(height, max(1, image.height - y))
        image = image.crop((x, y, x + width, y + height))

    rotation = rotation % 360
    if rotation:
        image = image.rotate(-rotation, expand=True, resample=Image.Resampling.BICUBIC)
    image = ImageEnhance.Brightness(image).enhance(brightness)
    image = ImageEnhance.Contrast(image).enhance(contrast)
    image = ImageEnhance.Sharpness(image).enhance(sharpness)
    return ImageOps.fit(image, CARD_SIZE, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))


def render_a4_sheet(front: Image.Image | None, back: Image.Image | None, show_guides: bool = True) -> Image.Image:
    sheet = Image.new("RGB", A4_SIZE, "white")
    draw = ImageDraw.Draw(sheet)
    card_w, card_h = CARD_SIZE

    # Center the pair as a compact, print-ready vertical arrangement.
    gap_y = round(8 * DPI / 25.4)
    pair_height = card_h * 2 + gap_y
    x = (A4_SIZE[0] - card_w) // 2
    y = max(round(12 * DPI / 25.4), (A4_SIZE[1] - pair_height) // 2)

    for label, image, top in (("FRONT", front, y), ("BACK", back, y + card_h + gap_y)):
        if image is not None:
            sheet.paste(image, (x, top))
        if show_guides:
            draw.rectangle((x, top, x + card_w - 1, top + card_h - 1), outline="#777777", width=2)
            draw.line((x, top, x + 18, top), fill="#777777", width=2)
            draw.line((x, top, x, top + 18), fill="#777777", width=2)

        if image is None:
            draw.rectangle((x, top, x + card_w - 1, top + card_h - 1), fill="#f3f4f6", outline="#9ca3af", width=2)
            draw.text((x + card_w // 2 - 70, top + card_h // 2 - 8), f"{label} card", fill="#6b7280")

    return sheet

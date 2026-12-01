from __future__ import annotations

from io import BytesIO

import fitz
from PIL import Image

from .card_engine import A4_SIZE, DPI


def image_to_png(image: Image.Image) -> bytes:
    output = BytesIO()
    image.save(output, format="PNG", dpi=(DPI, DPI))
    return output.getvalue()


def image_to_pdf(image: Image.Image) -> bytes:
    png = image_to_png(image)
    document = fitz.open()
    page = document.new_page(width=210 * 72 / 25.4, height=297 * 72 / 25.4)
    page.insert_image(page.rect, stream=png, keep_proportion=True)
    pdf = document.tobytes(deflate=True)
    document.close()
    return pdf

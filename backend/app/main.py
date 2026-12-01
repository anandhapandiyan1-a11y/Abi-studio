from __future__ import annotations

import json
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .card_engine import load_source, process_card, render_a4_sheet
from .pdf_utils import image_to_pdf, image_to_png

app = FastAPI(title="PVC Card Print & Layout Tool", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


def parse_crop(value: str | None, name: str) -> tuple[int, int, int, int] | None:
    if not value:
        return None
    try:
        data = json.loads(value)
        return (int(data["x"]), int(data["y"]), int(data["width"]), int(data["height"]))
    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid {name} crop settings") from exc


def bounded_float(value: str, name: str, minimum: float = 0.0, maximum: float = 3.0) -> float:
    try:
        number = float(value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid {name}") from exc
    if not minimum <= number <= maximum:
        raise HTTPException(status_code=422, detail=f"{name} must be between {minimum} and {maximum}")
    return number


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/generate-sheet")
async def generate_sheet(
    front: UploadFile | None = File(default=None),
    back: UploadFile | None = File(default=None),
    format: Literal["png", "pdf"] = Form(default="png"),
    front_crop: str | None = Form(default=None),
    back_crop: str | None = Form(default=None),
    front_rotation: int = Form(default=0),
    back_rotation: int = Form(default=0),
    brightness: str = Form(default="1"),
    contrast: str = Form(default="1"),
    sharpness: str = Form(default="1"),
    front_page: int = Form(default=0),
    back_page: int = Form(default=0),
    show_guides: bool = Form(default=True),
) -> Response:
    if front is None and back is None:
        raise HTTPException(status_code=422, detail="Upload at least one front or back image/PDF")

    try:
        front_image = None
        back_image = None
        brightness_value = bounded_float(brightness, "Brightness", 0.0, 3.0)
        contrast_value = bounded_float(contrast, "Contrast", 0.0, 3.0)
        sharpness_value = bounded_float(sharpness, "Sharpness", 0.0, 3.0)

        if front:
            source = load_source(await front.read(), front.filename or "upload", front_page)
            front_image = process_card(source, parse_crop(front_crop, "front"), front_rotation, brightness_value, contrast_value, sharpness_value)
        if back:
            source = load_source(await back.read(), back.filename or "upload", back_page)
            back_image = process_card(source, parse_crop(back_crop, "back"), back_rotation, brightness_value, contrast_value, sharpness_value)

        sheet = render_a4_sheet(front_image, back_image, show_guides)
        if format == "pdf":
            return Response(content=image_to_pdf(sheet), media_type="application/pdf", headers={"Content-Disposition": "attachment; filename=pvc-card-sheet.pdf"})
        return Response(content=image_to_png(sheet), media_type="image/png", headers={"Content-Disposition": "attachment; filename=pvc-card-sheet.png"})
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Could not generate the card sheet") from exc

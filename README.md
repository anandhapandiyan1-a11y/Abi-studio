# PVC Card Print & Layout Tool

A local FastAPI + React/Vite MVP for placing front and back CR80 cards on a 300 DPI A4 sheet.

## Measurements

- CR80: `85.6 × 54.0 mm` → `1011 × 638 px` at 300 DPI
- A4: `210 × 297 mm` → `2480 × 3508 px` at 300 DPI

## Backend setup (Windows)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

## Frontend setup

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open: http://localhost:5173

## Features

- PNG/JPG upload and PDF page rendering
- Front/back card selection and rotation
- Brightness, contrast, sharpness, and alignment guides
- 300 DPI PNG or A4 PDF export
- `/health` and `/api/generate-sheet` backend endpoints

Backend API crop options are accepted as JSON form fields: `{"x":0,"y":0,"width":1000,"height":600}` via `front_crop` and `back_crop`.

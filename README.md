# Passport & Photo Crop Studio

Browser-only React/Vite passport photo and A4 sheet crop studio.

## Run locally

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## Vercel deployment

Deploy the repository root. `vercel.json` runs installation and builds `frontend/` automatically.

```text
Install: npm install --prefix frontend
Build: npm run build --prefix frontend
Output: frontend/dist
```

## Features

- Single passport photo editing
- 8-photo `4 × 2` A4 sheet
- 6-photo `3 × 2` A4 sheet
- Group/Bulk and Individual slot assignment
- Pan, zoom, brightness, and contrast controls
- JPG/PNG download and direct print

No Python backend is required.

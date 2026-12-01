import { useEffect, useRef, useState } from 'react'

const PASSPORT = { width: 413, height: 531 }
const DPI = 300

function Slider({ label, value, min, max, step = 1, onChange, suffix = '' }) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-600">
        <span>{label}</span>
        <span className="min-w-12 rounded-md bg-slate-100 px-2 py-1 text-right tabular-nums text-slate-700">{value}{suffix}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="block w-full"
      />
    </label>
  )
}

function pngWithDpi(blob, dpi) {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer)
    const ppm = Math.round(dpi / 0.0254)

    const crcTable = []
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
    const crc32 = (data) => {
      let crc = 0xffffffff
      for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
      return (crc ^ 0xffffffff) >>> 0
    }

    const data = new Uint8Array(9)
    const view = new DataView(data.buffer)
    view.setUint32(0, ppm)
    view.setUint32(4, ppm)
    data[8] = 1

    const type = new Uint8Array([112, 72, 89, 115])
    const crcInput = new Uint8Array(13)
    crcInput.set(type)
    crcInput.set(data, 4)

    const chunk = new Uint8Array(21)
    const chunkView = new DataView(chunk.buffer)
    chunkView.setUint32(0, 9)
    chunk.set(type, 4)
    chunk.set(data, 8)
    chunkView.setUint32(17, crc32(crcInput))

    let offset = 8
    while (offset + 12 <= bytes.length) {
      const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
      const name = String.fromCharCode(...bytes.slice(offset + 4, offset + 8))
      if (name === 'IHDR') {
        const insertAt = offset + 12 + length
        const result = new Uint8Array(bytes.length + chunk.length)
        result.set(bytes.slice(0, insertAt), 0)
        result.set(chunk, insertAt)
        result.set(bytes.slice(insertAt), insertAt + chunk.length)
        return new Blob([result], { type: 'image/png' })
      }
      offset += 12 + length
    }
    return blob
  })
}

function jpgWithDpi(blob, dpi) {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer)
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let offset = 2
    while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
      const marker = bytes[offset + 1]
      if (marker === 0xda || marker === 0xd9) break
      if (marker === 0xe0 && offset + 18 <= bytes.length) {
        if (String.fromCharCode(...bytes.slice(offset + 4, offset + 9)) === 'JFIF') {
          view.setUint8(offset + 11, 1)
          view.setUint16(offset + 12, dpi)
          view.setUint16(offset + 14, dpi)
          return new Blob([bytes], { type: 'image/jpeg' })
        }
      }
      const length = view.getUint16(offset + 2)
      if (length < 2) break
      offset += 2 + length
    }

    const segment = new Uint8Array([
      0xff, 0xe0, 0x00, 0x10,
      0x4a, 0x46, 0x49, 0x46, 0x00,
      0x01, 0x01, 0x01,
      (dpi >> 8) & 0xff, dpi & 0xff,
      (dpi >> 8) & 0xff, dpi & 0xff,
      0x00, 0x00,
    ])
    const result = new Uint8Array(bytes.length + segment.length)
    result.set(bytes.slice(0, 2), 0)
    result.set(segment, 2)
    result.set(bytes.slice(2), 2 + segment.length)
    return new Blob([result], { type: 'image/jpeg' })
  })
}

export default function App() {
  const canvasRef = useRef(null)
  const dragRef = useRef(null)
  const [image, setImage] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [preset, setPreset] = useState('passport')
  const [customWidth, setCustomWidth] = useState(413)
  const [customHeight, setCustomHeight] = useState(531)
  const [lockAspect, setLockAspect] = useState(true)
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [exporting, setExporting] = useState(false)

  const outputWidth = preset === 'passport' ? PASSPORT.width : Math.max(1, Math.min(3000, Number(customWidth) || 1))
  const outputHeight = preset === 'passport' ? PASSPORT.height : Math.max(1, Math.min(3000, Number(customHeight) || 1))

  function cropGeometry() {
    if (!canvasRef.current || !image) return null
    const baseScale = Math.max(outputWidth / image.naturalWidth, outputHeight / image.naturalHeight)
    const scale = baseScale * zoom
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    const overflowX = Math.max(0, width - outputWidth)
    const overflowY = Math.max(0, height - outputHeight)
    const clampedX = overflowX === 0 ? 0 : Math.max(-1, Math.min(1, panX / 100))
    const clampedY = overflowY === 0 ? 0 : Math.max(-1, Math.min(1, panY / 100))
    return { width, height, overflowX, overflowY, x: (outputWidth - width) / 2 + clampedX * overflowX / 2, y: (outputHeight - height) / 2 + clampedY * overflowY / 2 }
  }

  function drawCanvas() {
    const canvas = canvasRef.current
    if (!canvas || !image) return
    canvas.width = outputWidth
    canvas.height = outputHeight
    const context = canvas.getContext('2d')
    if (!context) return

    context.save()
    context.clearRect(0, 0, outputWidth, outputHeight)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.filter = `brightness(${brightness}%) contrast(${contrast}%)`

    const geometry = cropGeometry()
    if (geometry) context.drawImage(image, geometry.x, geometry.y, geometry.width, geometry.height)
    context.restore()
  }

  useEffect(drawCanvas, [image, outputWidth, outputHeight, panX, panY, zoom, brightness, contrast])

  function loadFile(file) {
    setError('')
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a valid JPG, PNG, or WEBP image.')
      return
    }
    if (file.size > 25 * 1024 * 1024) {
      setError('Image is too large. The maximum size is 25 MB.')
      return
    }

    const objectUrl = URL.createObjectURL(file)
    const nextImage = new Image()
    nextImage.onload = () => {
      URL.revokeObjectURL(objectUrl)
      if (!nextImage.naturalWidth || !nextImage.naturalHeight) {
        setError('This image has invalid dimensions.')
        return
      }
      setImage(nextImage)
      setFileName(file.name)
      resetAdjustments()
    }
    nextImage.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setError('This image could not be decoded. It may be corrupt.')
    }
    nextImage.src = objectUrl
  }

  function setWidth(value) {
    const width = Math.max(1, Math.min(3000, Number(value) || 1))
    setCustomWidth(width)
    if (lockAspect) setCustomHeight(Math.max(1, Math.round(width * PASSPORT.height / PASSPORT.width)))
  }

  function setHeight(value) {
    const height = Math.max(1, Math.min(3000, Number(value) || 1))
    setCustomHeight(height)
    if (lockAspect) setCustomWidth(Math.max(1, Math.round(height * PASSPORT.width / PASSPORT.height)))
  }

  function resetAdjustments() {
    setPanX(0)
    setPanY(0)
    setZoom(1)
    setBrightness(100)
    setContrast(100)
  }

  function updatePanFromPointer(dx, dy) {
    const geometry = cropGeometry()
    if (!geometry) return
    if (geometry.overflowX > 0) setPanX((value) => Math.max(-100, Math.min(100, value + dx / geometry.overflowX * 200)))
    if (geometry.overflowY > 0) setPanY((value) => Math.max(-100, Math.min(100, value + dy / geometry.overflowY * 200)))
  }

  function onPointerDown(event) {
    if (!image) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { x: event.clientX, y: event.clientY }
  }

  function onPointerMove(event) {
    if (!dragRef.current) return
    const dx = event.clientX - dragRef.current.x
    const dy = event.clientY - dragRef.current.y
    dragRef.current = { x: event.clientX, y: event.clientY }
    const rect = canvasRef.current.getBoundingRect?.() || canvasRef.current.getBoundingClientRect()
    const scaleX = outputWidth / rect.width
    const scaleY = outputHeight / rect.height
    updatePanFromPointer(dx * scaleX, dy * scaleY)
  }

  function onPointerUp(event) {
    if (dragRef.current && event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
  }

  function onWheel(event) {
    if (!image) return
    event.preventDefault()
    setZoom((value) => Math.max(1, Math.min(3, Number((value - event.deltaY * 0.001).toFixed(2)))))
  }

  async function download(format) {
    if (!image) {
      setError('Upload an image before downloading.')
      return
    }
    setExporting(true)
    setError('')
    drawCanvas()

    const canvas = canvasRef.current
    const mime = format === 'jpg' ? 'image/jpeg' : 'image/png'
    canvas.toBlob(async (blob) => {
      if (!blob) {
        setError('Export failed. Please try again.')
        setExporting(false)
        return
      }
      try {
        const dpiBlob = format === 'jpg' ? await jpgWithDpi(blob, DPI) : await pngWithDpi(blob, DPI)
        const url = URL.createObjectURL(dpiBlob)
        const link = document.createElement('a')
        link.href = url
        link.download = `passport-photo-${outputWidth}x${outputHeight}.${format === 'jpg' ? 'jpg' : 'png'}`
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
      } catch {
        setError('DPI metadata could not be added. Please retry.')
      } finally {
        setExporting(false)
      }
    }, mime, 0.96)
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto grid min-h-screen max-w-[1180px] grid-cols-1 bg-slate-100 lg:grid-cols-[minmax(440px,1fr)_360px]">
        <section className="flex min-h-[520px] flex-col items-center justify-center border-b border-slate-200 bg-slate-50 p-5 lg:min-h-screen lg:border-b-0 lg:border-r">
          <div className="mb-4 w-full max-w-[520px]">
            <div
              onDragEnter={(event) => { event.preventDefault(); setDragOver(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => { event.preventDefault(); setDragOver(false); loadFile(event.dataTransfer.files?.[0]) }}
              className={`rounded-xl border-2 border-dashed px-4 py-3 text-center transition ${dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white'}`}
            >
              <label className="cursor-pointer">
                <span className="block truncate text-sm font-semibold text-slate-700">{fileName || 'Drop a photo here or choose file'}</span>
                <span className="mt-1 block text-xs text-slate-400">JPG · PNG · WEBP · max 25 MB</span>
                <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => loadFile(event.target.files?.[0])} />
              </label>
            </div>
            {error && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}
          </div>

          <div
            className="relative flex max-h-[calc(100vh-260px)] max-w-full items-center justify-center overflow-hidden bg-white shadow-[0_20px_45px_-20px_rgba(15,23,42,0.38)] ring-1 ring-slate-300 touch-none cursor-grab active:cursor-grabbing"
            style={{ aspectRatio: `${outputWidth}/${outputHeight}`, width: `min(440px, 78vw, calc((100vh - 260px) * ${outputWidth}/${outputHeight}))` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={onWheel}
          >
            {!image && <span className="absolute z-10 text-sm font-medium text-slate-400">Live preview</span>}
            <canvas ref={canvasRef} className="h-full w-full object-contain" aria-label="Passport photo preview" />
          </div>

          <div className="mt-4 grid w-full max-w-[520px] grid-cols-2 gap-2">
            <button type="button" disabled={!image || exporting} onClick={() => download('jpg')} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 shadow-sm hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50">Download JPG</button>
            <button type="button" disabled={!image || exporting} onClick={() => download('png')} className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">Download PNG</button>
          </div>
        </section>

        <aside className="bg-white p-5">
          <div className="mb-5 flex items-end justify-between">
            <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Photo tool</p><h1 className="mt-1 text-lg font-bold">Passport Crop</h1></div>
            <span className="text-xs font-semibold text-slate-400">300 DPI</span>
          </div>

          <div className="space-y-5">
            <section>
              <h2 className="mb-3 text-sm font-bold">1. Size preset</h2>
              <select value={preset} onChange={(event) => { setPreset(event.target.value); setPanX(0); setPanY(0) }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500">
                <option value="passport">Passport · 413 × 531 px</option>
                <option value="custom">Custom size</option>
              </select>
              {preset === 'custom' && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-xs font-semibold text-slate-600">Width px<input type="number" min="1" max="3000" value={customWidth} onChange={(event) => setWidth(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2" /></label>
                  <label className="text-xs font-semibold text-slate-600">Height px<input type="number" min="1" max="3000" value={customHeight} onChange={(event) => setHeight(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2" /></label>
                  <label className="col-span-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={lockAspect} onChange={(event) => setLockAspect(event.target.checked)} />Lock aspect ratio</label>
                </div>
              )}
            </section>

            <section className="border-t border-slate-100 pt-5">
              <h2 className="mb-3 text-sm font-bold">2. Crop & position</h2>
              <div className="space-y-4">
                <Slider label="Pan X" value={Math.round(panX)} min={-100} max={100} onChange={setPanX} />
                <Slider label="Pan Y" value={Math.round(panY)} min={-100} max={100} onChange={setPanY} />
                <Slider label="Zoom" value={Number(zoom.toFixed(2))} min={1} max={3} step={0.01} onChange={setZoom} suffix="×" />
              </div>
            </section>

            <section className="border-t border-slate-100 pt-5">
              <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold">3. Brightness & contrast</h2><button type="button" onClick={resetAdjustments} className="text-xs font-semibold text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline">Reset adjustments</button></div>
              <div className="space-y-4">
                <Slider label="Brightness" value={brightness} min={50} max={150} suffix="%" onChange={setBrightness} />
                <Slider label="Contrast" value={contrast} min={50} max={150} suffix="%" onChange={setContrast} />
              </div>
            </section>
          </div>
        </aside>
      </div>
    </main>
  )
}

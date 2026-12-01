import { useEffect, useRef, useState } from 'react'

const PASSPORT = { width: 413, height: 531 }
const A4 = { width: 2480, height: 3508 }
const DPI = 300

function Slider({ label, value, min, max, step = 1, onChange, suffix = '' }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex justify-between text-xs font-semibold text-slate-600">
        <span>{label}</span><span className="rounded bg-slate-100 px-2 py-0.5 tabular-nums">{value}{suffix}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full" />
    </label>
  )
}

async function pngWithDpi(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const ppm = Math.round(dpi / 0.0254)
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc32 = (data) => {
    let crc = 0xffffffff
    for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
    return (crc ^ 0xffffffff) >>> 0
  }
  const data = new Uint8Array(9)
  new DataView(data.buffer).setUint32(0, ppm)
  new DataView(data.buffer).setUint32(4, ppm)
  data[8] = 1
  const type = new Uint8Array([112, 72, 89, 115])
  const crcInput = new Uint8Array(13); crcInput.set(type); crcInput.set(data, 4)
  const chunk = new Uint8Array(21); const view = new DataView(chunk.buffer)
  view.setUint32(0, 9); chunk.set(type, 4); chunk.set(data, 8); view.setUint32(17, crc32(crcInput))
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
    const name = String.fromCharCode(...bytes.slice(offset + 4, offset + 8))
    if (name === 'IHDR') {
      const insertAt = offset + 12 + length
      const result = new Uint8Array(bytes.length + chunk.length)
      result.set(bytes.slice(0, insertAt)); result.set(chunk, insertAt); result.set(bytes.slice(insertAt), insertAt + chunk.length)
      return new Blob([result], { type: 'image/png' })
    }
    offset += 12 + length
  }
  return blob
}

async function jpgWithDpi(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob
  const segment = new Uint8Array([0xff,0xe0,0x00,0x10,0x4a,0x46,0x49,0x46,0x00,0x01,0x01,0x01,(dpi>>8)&255,dpi&255,(dpi>>8)&255,dpi&255,0,0])
  const result = new Uint8Array(bytes.length + segment.length)
  result.set(bytes.slice(0,2)); result.set(segment,2); result.set(bytes.slice(2),2+segment.length)
  return new Blob([result], { type: 'image/jpeg' })
}

const emptySlots = (count) => Array.from({ length: count }, () => ({ image: null, panX: 0, panY: 0, zoom: 1 }))

export default function MultiPhotoApp() {
  const singleCanvasRef = useRef(null)
  const sheetCanvasRef = useRef(null)
  const dragRef = useRef(null)
  const fileInputRef = useRef(null)

  const [image, setImage] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [preset, setPreset] = useState('passport')
  const [customWidth, setCustomWidth] = useState(413)
  const [customHeight, setCustomHeight] = useState(531)
  const [lockAspect, setLockAspect] = useState(true)
  const [sheetMode, setSheetMode] = useState(false)
  const [sheetPreset, setSheetPreset] = useState('8')
  const [assignmentMode, setAssignmentMode] = useState('group')
  const [activeSlot, setActiveSlot] = useState(0)
  const [slots, setSlots] = useState(() => emptySlots(8))
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [exporting, setExporting] = useState(false)

  const slotCount = sheetPreset === '8' ? 8 : 6
  const grid = sheetPreset === '8' ? { columns: 4, rows: 2 } : { columns: 3, rows: 2 }
  const outputWidth = preset === 'passport' ? PASSPORT.width : Math.max(1, Math.min(3000, Number(customWidth) || 1))
  const outputHeight = preset === 'passport' ? PASSPORT.height : Math.max(1, Math.min(3000, Number(customHeight) || 1))

  useEffect(() => {
    setSlots((previous) => {
      const next = emptySlots(slotCount)
      previous.forEach((slot, index) => { if (index < slotCount) next[index] = slot })
      return next
    })
    setActiveSlot((value) => Math.min(value, slotCount - 1))
  }, [slotCount])

  function activeCrop() {
    if (assignmentMode === 'individual' && sheetMode) return slots[activeSlot]
    return { image, panX, panY, zoom }
  }

  function setActiveCrop(next) {
    if (assignmentMode === 'individual' && sheetMode) {
      setSlots((previous) => previous.map((slot, index) => index === activeSlot ? { ...slot, ...next } : slot))
    } else {
      if (next.panX !== undefined) setPanX(next.panX)
      if (next.panY !== undefined) setPanY(next.panY)
      if (next.zoom !== undefined) setZoom(next.zoom)
    }
  }

  function geometry(img, width, height, panXValue, panYValue, zoomValue) {
    const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * zoomValue
    const renderWidth = img.naturalWidth * scale
    const renderHeight = img.naturalHeight * scale
    const overflowX = Math.max(0, renderWidth - width)
    const overflowY = Math.max(0, renderHeight - height)
    const x = (width - renderWidth) / 2 + Math.max(-1, Math.min(1, panXValue / 100)) * overflowX / 2
    const y = (height - renderHeight) / 2 + Math.max(-1, Math.min(1, panYValue / 100)) * overflowY / 2
    return { x, y, width: renderWidth, height: renderHeight }
  }

  function drawPhoto(context, img, slotWidth, slotHeight, crop) {
    context.save()
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, slotWidth, slotHeight)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.filter = `brightness(${brightness}%) contrast(${contrast}%)`
    const size = geometry(img, slotWidth, slotHeight, crop.panX, crop.panY, crop.zoom)
    context.drawImage(img, size.x, size.y, size.width, size.height)
    context.restore()
  }

  function drawSingle() {
    const canvas = singleCanvasRef.current
    if (!canvas) return
    canvas.width = outputWidth; canvas.height = outputHeight
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, outputWidth, outputHeight)
    const crop = activeCrop()
    if (crop?.image) drawPhoto(context, crop.image, outputWidth, outputHeight, crop)
  }

  function sheetLayout() {
    const margin = 130
    const gapX = 42
    const gapY = 48
    const availableWidth = A4.width - margin * 2 - gapX * (grid.columns - 1)
    const availableHeight = A4.height - margin * 2 - gapY * (grid.rows - 1)
    const aspect = outputWidth / outputHeight
    let slotWidth = Math.floor(availableWidth / grid.columns)
    let slotHeight = Math.floor(slotWidth / aspect)
    if (slotHeight * grid.rows > availableHeight) {
      slotHeight = Math.floor(availableHeight / grid.rows)
      slotWidth = Math.floor(slotHeight * aspect)
    }
    const totalWidth = slotWidth * grid.columns + gapX * (grid.columns - 1)
    const totalHeight = slotHeight * grid.rows + gapY * (grid.rows - 1)
    const startX = Math.floor((A4.width - totalWidth) / 2)
    const startY = Math.floor((A4.height - totalHeight) / 2)
    return { slotWidth, slotHeight, gapX, gapY, startX, startY }
  }

  function drawSheet() {
    const canvas = sheetCanvasRef.current
    if (!canvas) return
    canvas.width = A4.width; canvas.height = A4.height
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, A4.width, A4.height)
    const layout = sheetLayout()

    for (let index = 0; index < slotCount; index += 1) {
      const column = index % grid.columns
      const row = Math.floor(index / grid.columns)
      const x = layout.startX + column * (layout.slotWidth + layout.gapX)
      const y = layout.startY + row * (layout.slotHeight + layout.gapY)
      context.save()
      context.beginPath(); context.rect(x, y, layout.slotWidth, layout.slotHeight); context.clip()
      const slot = slots[index]
      const crop = assignmentMode === 'group' ? { image, panX, panY, zoom } : slot
      if (crop.image) drawPhoto(context, crop.image, layout.slotWidth, layout.slotHeight, crop)
      else { context.fillStyle = '#f1f5f9'; context.fillRect(x, y, layout.slotWidth, layout.slotHeight) }
      context.restore()
      context.strokeStyle = index === activeSlot && assignmentMode === 'individual' ? '#2563eb' : '#94a3b8'
      context.lineWidth = index === activeSlot && assignmentMode === 'individual' ? 5 : 2
      context.strokeRect(x, y, layout.slotWidth, layout.slotHeight)
      if (!crop.image) {
        context.fillStyle = '#64748b'; context.font = '42px sans-serif'; context.textAlign = 'center'
        context.fillText(`${index + 1}`, x + layout.slotWidth / 2, y + layout.slotHeight / 2)
      }
    }
  }

  useEffect(drawSingle, [image, slots, activeSlot, assignmentMode, sheetMode, panX, panY, zoom, brightness, contrast, outputWidth, outputHeight])
  useEffect(drawSheet, [image, slots, activeSlot, assignmentMode, sheetMode, sheetPreset, panX, panY, zoom, brightness, contrast, outputWidth, outputHeight])

  function loadFile(file) {
    setError('')
    if (!file) return
    const valid = ['image/jpeg','image/png','image/webp'].includes(file.type) || /\.(jpg|jpeg|png|webp)$/i.test(file.name)
    if (!valid) { setError('Choose a valid JPG, PNG, or WEBP image.'); return }
    if (file.size > 25 * 1024 * 1024) { setError('Image is too large. The maximum size is 25 MB.'); return }
    const url = URL.createObjectURL(file)
    const next = new Image()
    next.onload = () => {
      URL.revokeObjectURL(url)
      if (!next.naturalWidth || !next.naturalHeight) { setError('This image has invalid dimensions.'); return }
      setFileName(file.name)
      if (sheetMode && assignmentMode === 'individual') {
        setSlots((previous) => previous.map((slot, index) => index === activeSlot ? { image: next, panX: 0, panY: 0, zoom: 1 } : slot))
      } else {
        setImage(next); resetAdjustments()
      }
    }
    next.onerror = () => { URL.revokeObjectURL(url); setError('This image could not be decoded. It may be corrupt.') }
    next.src = url
  }

  function setWidth(value) { const width = Math.max(1,Math.min(3000,Number(value)||1)); setCustomWidth(width); if(lockAspect) setCustomHeight(Math.max(1,Math.round(width*PASSPORT.height/PASSPORT.width))) }
  function setHeight(value) { const height = Math.max(1,Math.min(3000,Number(value)||1)); setCustomHeight(height); if(lockAspect) setCustomWidth(Math.max(1,Math.round(height*PASSPORT.width/PASSPORT.height))) }
  function resetAdjustments() { setPanX(0); setPanY(0); setZoom(1); setBrightness(100); setContrast(100); setSlots((previous) => previous.map((slot) => ({ ...slot, panX:0, panY:0, zoom:1 }))) }

  function updatePan(dx, dy) {
    const crop = activeCrop(); if (!crop?.image) return
    const geometryValue = geometry(crop.image, outputWidth, outputHeight, crop.panX, crop.panY, crop.zoom)
    const overflowX = Math.max(0, geometryValue.width - outputWidth)
    const overflowY = Math.max(0, geometryValue.height - outputHeight)
    if (overflowX > 0) setActiveCrop({ panX: Math.max(-100, Math.min(100, crop.panX + dx / overflowX * 200)) })
    if (overflowY > 0) setActiveCrop({ panY: Math.max(-100, Math.min(100, crop.panY + dy / overflowY * 200)) })
  }

  function pointerDown(event) { if (!activeCrop()?.image) return; event.currentTarget.setPointerCapture(event.pointerId); dragRef.current = { x:event.clientX, y:event.clientY } }
  function pointerMove(event) { if(!dragRef.current) return; const dx=event.clientX-dragRef.current.x; const dy=event.clientY-dragRef.current.y; dragRef.current={x:event.clientX,y:event.clientY}; const rect=event.currentTarget.getBoundingClientRect(); updatePan(dx*outputWidth/rect.width,dy*outputHeight/rect.height) }
  function pointerUp(event) { if(dragRef.current && event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); dragRef.current=null }
  function wheel(event) {
    if (!activeCrop()?.image) return
    event.preventDefault()
    const value = activeCrop().zoom - event.deltaY * 0.001
    setActiveCrop({ zoom: Math.max(1, Math.min(3, Number(value.toFixed(2)))) })
  }

  function clickSheetSlot(event) {
    if (!sheetMode || assignmentMode !== 'individual') return
    const rect = sheetCanvasRef.current.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width * A4.width
    const y = (event.clientY - rect.top) / rect.height * A4.height
    const layout = sheetLayout()
    for (let index=0; index<slotCount; index+=1) {
      const column=index%grid.columns; const row=Math.floor(index/grid.columns)
      const slotX=layout.startX+column*(layout.slotWidth+layout.gapX); const slotY=layout.startY+row*(layout.slotHeight+layout.gapY)
      if(x>=slotX && x<=slotX+layout.slotWidth && y>=slotY && y<=slotY+layout.slotHeight) { setActiveSlot(index); setImage(slots[index]?.image || null); return }
    }
  }

  async function download(format) {
    if (sheetMode) {
      const hasPhoto = assignmentMode === 'group' ? Boolean(image) : slots.some((slot) => slot.image)
      if (!hasPhoto) { setError('Upload at least one photo before downloading.'); return }
    } else if (!activeCrop()?.image) { setError('Upload a photo before downloading.'); return }
    setExporting(true); setError('')
    const canvas = sheetMode ? sheetCanvasRef.current : singleCanvasRef.current
    if (sheetMode) drawSheet(); else drawSingle()
    canvas.toBlob(async (blob) => {
      if (!blob) { setError('Export failed. Please try again.'); setExporting(false); return }
      const dpiBlob=format==='jpg'?await jpgWithDpi(blob,DPI):await pngWithDpi(blob,DPI)
      const url=URL.createObjectURL(dpiBlob); const link=document.createElement('a')
      link.href=url; link.download=sheetMode?`photo-sheet-${sheetPreset}.${format}`:`passport-photo-${outputWidth}x${outputHeight}.${format}`
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url); setExporting(false)
    },format==='jpg'?'image/jpeg':'image/png',0.96)
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto grid min-h-screen max-w-[1180px] grid-cols-1 bg-slate-100 lg:grid-cols-[minmax(440px,1fr)_360px]">
        <section className="flex min-h-[520px] flex-col items-center justify-center border-b border-slate-200 bg-slate-50 p-5 lg:min-h-screen lg:border-r">
          <div className="mb-3 w-full max-w-[520px]">
            <div onDragEnter={(event)=>{event.preventEvent?.();event.preventDefault();setDragOver(true)}} onDragOver={(event)=>event.preventDefault()} onDragLeave={()=>setDragOver(false)} onDrop={(event)=>{event.preventDefault();setDragOver(false);loadFile(event.dataTransfer.files?.[0])}} className={`rounded-xl border-2 border-dashed px-4 py-3 text-center ${dragOver?'border-blue-500 bg-blue-50':'border-slate-300 bg-white'}`}>
              <label className="cursor-pointer"><span className="block truncate text-sm font-semibold">{fileName||'Drop a photo or choose file'}</span><span className="mt-1 block text-xs text-slate-400">JPG · PNG · WEBP · max 25 MB</span><input ref={fileInputRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event)=>loadFile(event.target.files?.[0])}/></label>
            </div>
            {error&&<p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}
          </div>

          {sheetMode ? (
            <canvas ref={sheetCanvasRef} onClick={clickSheetSlot} className={`max-h-[calc(100vh-250px)] max-w-full bg-white shadow-xl ring-1 ring-slate-300 ${assignmentMode==='individual'?'cursor-pointer':''}`} aria-label="Photo sheet preview" style={{aspectRatio:`${A4.width}/${A4.height}`,height:'min(720px,calc(100vh - 250px))',width:'auto'}} />
          ) : (
            <div className="relative flex max-h-[calc(100vh-250px)] max-w-full items-center justify-center overflow-hidden bg-white shadow-xl ring-1 ring-slate-300 touch-none cursor-grab active:cursor-grabbing" style={{aspectRatio:`${outputWidth}/${outputHeight}`,width:`min(440px,78vw,calc((100vh - 250px)*${outputWidth}/${outputHeight}))`}} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onWheel={wheel}>
              {!activeCrop()?.image&&<span className="absolute text-sm text-slate-400">Live preview</span>}<canvas ref={singleCanvasRef} className="h-full w-full object-contain"/>
            </div>
          )}

          <div className="mt-3 grid w-full max-w-[520px] grid-cols-2 gap-2">
            <button type="button" disabled={exporting} onClick={()=>download('jpg')} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold shadow-sm disabled:opacity-50">Download JPG</button>
            <button type="button" disabled={exporting} onClick={()=>download('png')} className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Download PNG</button>
          </div>
        </section>

        <aside className="bg-white p-5">
          <div className="mb-4 flex items-end justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Photo tool</p><h1 className="mt-1 text-lg font-bold">Passport Crop</h1></div><span className="text-xs font-semibold text-slate-400">300 DPI</span></div>
          <div className="space-y-4">
            <section>
              <h2 className="mb-2 text-sm font-bold">1. Size preset & sheet layout</h2>
              <select value={preset} onChange={(event)=>{setPreset(event.target.value);resetAdjustments()}} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="passport">Passport · 413 × 531 px</option><option value="custom">Custom size</option></select>
              {preset==='custom'&&<div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Width px<input type="number" min="1" max="3000" value={customWidth} onChange={(event)=>setWidth(event.target.value)} className="mt-1 w-full rounded border px-2 py-1.5"/></label><label className="text-xs font-semibold">Height px<input type="number" min="1" max="3000" value={customHeight} onChange={(event)=>setHeight(event.target.value)} className="mt-1 w-full rounded border px-2 py-1.5"/></label><label className="col-span-2 flex gap-2 text-xs"><input type="checkbox" checked={lockAspect} onChange={(event)=>setLockAspect(event.target.checked)}/>Lock aspect ratio</label></div>}
              <div className="mt-3 grid grid-cols-2 rounded-lg bg-slate-100 p-1"><button type="button" onClick={()=>setSheetMode(false)} className={`rounded-md py-1.5 text-xs font-semibold ${!sheetMode?'bg-white shadow':''}`}>Single photo</button><button type="button" onClick={()=>setSheetMode(true)} className={`rounded-md py-1.5 text-xs font-semibold ${sheetMode?'bg-white shadow':''}`}>Sheet grid</button></div>
              {sheetMode&&<><select value={sheetPreset} onChange={(event)=>setSheetPreset(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="8">8 Photos · 4 × 2</option><option value="6">6 Photos · 3 × 2</option></select><div className="mt-2 grid grid-cols-2 rounded-lg bg-slate-100 p-1"><button type="button" onClick={()=>setAssignmentMode('group')} className={`rounded-md py-1.5 text-xs font-semibold ${assignmentMode==='group'?'bg-white shadow':''}`}>Group / Bulk</button><button type="button" onClick={()=>setAssignmentMode('individual')} className={`rounded-md py-1.5 text-xs font-semibold ${assignmentMode==='individual'?'bg-white shadow':''}`}>Individual</button></div>{assignmentMode==='individual'&&<p className="mt-2 text-xs text-slate-500">Slot {activeSlot+1} selected. Click a sheet slot, then upload a photo for it.</p>}</>}
            </section>

            <section className="border-t pt-4">
              <h2 className="mb-2 text-sm font-bold">2. Crop & position</h2><div className="space-y-3"><Slider label="Pan X" value={Math.round(activeCrop().panX)} min={-100} max={100} onChange={(value)=>setActiveCrop({panX:value})}/><Slider label="Pan Y" value={Math.round(activeCrop().panY)} min={-100} max={100} onChange={(value)=>setActiveCrop({panY:value})}/><Slider label="Zoom" value={Number(activeCrop().zoom.toFixed(2))} min={1} max={3} step={0.01} suffix="×" onChange={(value)=>setActiveCrop({zoom:value})}/></div>
            </section>

            <section className="border-t pt-4">
              <div className="mb-2 flex justify-between"><h2 className="text-sm font-bold">3. Brightness & contrast</h2><button type="button" onClick={resetAdjustments} className="text-xs text-slate-500 underline">Reset adjustments</button></div><div className="space-y-3"><Slider label="Brightness" value={brightness} min={50} max={150} suffix="%" onChange={setBrightness}/><Slider label="Contrast" value={contrast} min={50} max={150} suffix="%" onChange={setContrast}/></div>
            </section>
          </div>
        </aside>
      </div>
    </main>
  )
}

import { useEffect, useRef, useState } from 'react'

const DPI = 300
const PASSPORT = { width: 413, height: 531 }
const A4 = { width: 2480, height: 3508 }

function Slider({ label, value, min, max, step = 1, suffix = '', onChange }) {
  return <label className="block"><span className="mb-1.5 flex justify-between text-xs font-semibold text-slate-600"><span>{label}</span><span className="rounded bg-slate-100 px-2 py-0.5 tabular-nums">{value}{suffix}</span></span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full" /></label>
}

async function addPngDpi(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const ppm = Math.round(dpi / 0.0254)
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc32 = (data) => { let c = 0xffffffff; for (const byte of data) c = table[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const data = new Uint8Array(9); const dataView = new DataView(data.buffer); dataView.setUint32(0, ppm); dataView.setUint32(4, ppm); data[8] = 1
  const type = new Uint8Array([80,72,89,115]); const crcInput = new Uint8Array(13); crcInput.set(type); crcInput.set(data, 4)
  const chunk = new Uint8Array(21); const chunkView = new DataView(chunk.buffer); chunkView.setUint32(0, 9); chunk.set(type, 4); chunk.set(data, 8); chunkView.setUint32(17, crc32(crcInput))
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
    if (String.fromCharCode(...bytes.slice(offset + 4, offset + 8)) === 'IHDR') {
      const at = offset + 12 + length; const result = new Uint8Array(bytes.length + chunk.length)
      result.set(bytes.slice(0, at)); result.set(chunk, at); result.set(bytes.slice(at), at + chunk.length); return new Blob([result], { type: 'image/png' })
    }
    offset += 12 + length
  }
  return blob
}

async function addJpgDpi(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (bytes.length < 2 || bytes[0] !== 255 || bytes[1] !== 216) return blob
  const segment = new Uint8Array([255,224,0,16,74,70,73,70,0,1,1,1,(dpi>>8)&255,dpi&255,(dpi>>8)&255,dpi&255,0,0])
  const result = new Uint8Array(bytes.length + segment.length); result.set(bytes.slice(0, 2)); result.set(segment, 2); result.set(bytes.slice(2), 2 + segment.length)
  return new Blob([result], { type: 'image/jpeg' })
}

const makeSlots = (count) => Array.from({ length: count }, () => ({ image: null, panX: 0, panY: 0, zoom: 1 }))

export default function StudioApp() {
  const singleRef = useRef(null)
  const sheetRef = useRef(null)
  const dragRef = useRef(null)

  const [image, setImage] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [preset, setPreset] = useState('passport')
  const [customWidth, setCustomWidth] = useState(413)
  const [customHeight, setCustomHeight] = useState(531)
  const [lockAspect, setLockAspect] = useState(true)
  const [layoutMode, setLayoutMode] = useState('single')
  const [assignmentMode, setAssignmentMode] = useState('group')
  const [activeSlot, setActiveSlot] = useState(0)
  const [slots, setSlots] = useState(() => makeSlots(8))
  const [panX, setPanX] = useState(0)
  const [panY, setPanY] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [exporting, setExporting] = useState(false)
  const [orientation, setOrientation] = useState('portrait')
  const [printTone, setPrintTone] = useState('color')
  const [copies, setCopies] = useState(1)

  const slotCount = layoutMode === 'sheet8' ? 8 : layoutMode === 'sheet6' ? 6 : 0
  const grid = slotCount === 8 ? { columns: 4, rows: 2 } : { columns: 3, rows: 2 }
  const outputWidth = preset === 'passport' ? PASSPORT.width : Math.max(1, Math.min(3000, Number(customWidth) || 1))
  const outputHeight = preset === 'passport' ? PASSPORT.height : Math.max(1, Math.min(3000, Number(customHeight) || 1))

  function activeCrop() {
    if (layoutMode !== 'single' && assignmentMode === 'individual') return slots[activeSlot] || { image: null, panX: 0, panY: 0, zoom: 1 }
    return { image, panX, panY, zoom }
  }

  function updateActive(next) {
    if (layoutMode !== 'single' && assignmentMode === 'individual') {
      setSlots((old) => old.map((slot, index) => index === activeSlot ? { ...slot, ...next } : slot))
    } else {
      if ('panX' in next) setPanX(next.panX)
      if ('panY' in next) setPanY(next.panY)
      if ('zoom' in next) setZoom(next.zoom)
    }
  }

  function geometry(img, boxWidth, boxHeight, crop) {
    const scale = Math.max(boxWidth / img.naturalWidth, boxHeight / img.naturalHeight) * crop.zoom
    const width = img.naturalWidth * scale
    const height = img.naturalHeight * scale
    const overflowX = Math.max(0, width - boxWidth)
    const overflowY = Math.max(0, height - boxHeight)
    return { x: (boxWidth - width) / 2 + Math.max(-1, Math.min(1, crop.panX / 100)) * overflowX / 2, y: (boxHeight - height) / 2 + Math.max(-1, Math.min(1, crop.panY / 100)) * overflowY / 2, width, height }
  }

  function renderPhoto(context, img, width, height, crop) {
    context.save(); context.fillStyle = '#fff'; context.fillRect(0, 0, width, height)
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'
    context.filter = `brightness(${brightness}%) contrast(${contrast}%)`
    const size = geometry(img, width, height, crop); context.drawImage(img, size.x, size.y, size.width, size.height); context.restore()
  }

  function drawSingle() {
    const canvas = singleRef.current
    if (!canvas) return
    canvas.width = outputWidth; canvas.height = outputHeight
    const context = canvas.getContext('2d'); if (!context) return
    context.clearRect(0, 0, outputWidth, outputHeight)
    const crop = activeCrop(); if (crop.image) renderPhoto(context, crop.image, outputWidth, outputHeight, crop)
  }

  function sheetLayout() {
    const margin = 130, gapX = 42, gapY = 48
    const aspect = outputWidth / outputHeight
    let slotWidth = Math.floor((A4.width - margin * 2 - gapX * (grid.columns - 1)) / grid.columns)
    let slotHeight = Math.floor(slotWidth / aspect)
    const availableHeight = A4.height - margin * 2 - gapY * (grid.rows - 1)
    if (slotHeight * grid.rows > availableHeight) { slotHeight = Math.floor(availableHeight / grid.rows); slotWidth = Math.floor(slotHeight * aspect) }
    const totalWidth = slotWidth * grid.columns + gapX * (grid.columns - 1)
    const totalHeight = slotHeight * grid.rows + gapY * (grid.rows - 1)
    return { slotWidth, slotHeight, gapX, gapY, startX: Math.floor((A4.width - totalWidth) / 2), startY: Math.floor((A4.height - totalHeight) / 2) }
  }

  function drawSheet() {
    const canvas = sheetRef.current
    if (!canvas || slotCount === 0) return
    canvas.width = A4.width; canvas.height = A4.height
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, A4.width, A4.height)
    const layout = sheetLayout()
    for (let index = 0; index < slotCount; index++) {
      const column = index % grid.columns, row = Math.floor(index / grid.columns)
      const x = layout.startX + column * (layout.slotWidth + layout.gapX), y = layout.startY + row * (layout.slotHeight + layout.gapY)
      const crop = assignmentMode === 'group' ? { image, panX, panY, zoom } : slots[index]
      context.save(); context.beginPath(); context.rect(x, y, layout.slotWidth, layout.slotHeight); context.clip(); context.translate(x, y)
      if (crop.image) renderPhoto(context, crop.image, layout.slotWidth, layout.slotHeight, crop)
      else { context.fillStyle = '#f1f5f9'; context.fillRect(0, 0, layout.slotWidth, layout.slotHeight); context.fillStyle = '#64748b'; context.font = '42px sans-serif'; context.textAlign = 'center'; context.fillText(String(index + 1), layout.slotWidth / 2, layout.slotHeight / 2) }
      context.restore(); context.strokeStyle = assignmentMode === 'individual' && index === activeSlot ? '#2563eb' : '#94a3b8'; context.lineWidth = assignmentMode === 'individual' && index === activeSlot ? 5 : 2; context.strokeRect(x, y, layout.slotWidth, layout.slotHeight)
    }
  }

  useEffect(drawSingle, [image, slots, activeSlot, assignmentMode, layoutMode, panX, panY, zoom, brightness, contrast, outputWidth, outputHeight, printTone])
  useEffect(drawSheet, [image, slots, activeSlot, assignmentMode, layoutMode, panX, panY, zoom, brightness, contrast, outputWidth, outputHeight, printTone])

  function resetAdjustments() { setPanX(0); setPanY(0); setZoom(1); setBrightness(100); setContrast(100); setSlots((old) => old.map((slot) => ({ ...slot, panX: 0, panY: 0, zoom: 1 }))) }

  function loadFile(file) {
    setError('')
    if (!file) return
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) && !/\.(jpg|jpeg|png|webp)$/i.test(file.name)) { setError('Choose a valid JPG, PNG, or WEBP image.'); return }
    if (file.size > 25 * 1024 * 1024) { setError('Image is too large. The maximum size is 25 MB.'); return }
    const url = URL.createObjectURL(file); const next = new Image()
    next.onload = () => {
      URL.revokeObjectURL(url)
      if (!next.naturalWidth || !next.naturalHeight) { setError('This image has invalid dimensions.'); return }
      setFileName(file.name)
      if (layoutMode !== 'single' && assignmentMode === 'individual') setSlots((old) => old.map((slot, index) => index === activeSlot ? { image: next, panX: 0, panY: 0, zoom: 1 } : slot))
      else { setImage(next); setPanX(0); setPanY(0); setZoom(1) }
    }
    next.onerror = () => { URL.revokeObjectURL(url); setError('This image could not be decoded. It may be corrupt.') }
    next.src = url
  }

  function setWidth(value) { const width = Math.max(1, Math.min(3000, Number(value) || 1)); setCustomWidth(width); if (lockAspect) setCustomHeight(Math.max(1, Math.round(width * PASSPORT.height / PASSPORT.width))) }
  function setHeight(value) { const height = Math.max(1, Math.min(3000, Number(value) || 1)); setCustomHeight(height); if (lockAspect) setCustomWidth(Math.max(1, Math.round(height * PASSPORT.width / PASSPORT.height))) }

  function changeLayout(mode) {
    setLayoutMode(mode)
    setError('')
  }

  function updatePan(dx, dy) {
    const crop = activeCrop(); if (!crop.image) return
    const size = geometry(crop.image, outputWidth, outputHeight, crop)
    if (size.width > outputWidth) updateActive({ panX: Math.max(-100, Math.min(100, crop.panX + dx / (size.width - outputWidth) * 200)) })
    if (size.height > outputHeight) updateActive({ panY: Math.max(-100, Math.min(100, crop.panY + dy / (size.height - outputHeight) * 200)) })
  }

  const dragStart = (event) => { if (!activeCrop().image) return; event.currentTarget.setPointerCapture(event.pointerId); dragRef.current = { x: event.clientX, y: event.clientY } }
  const dragMove = (event) => { if (!dragRef.current) return; const dx = event.clientX - dragRef.current.x, dy = event.clientY - dragRef.current.y; dragRef.current = { x: event.clientX, y: event.clientY }; const rect = event.currentTarget.getBoundingClientRect(); updatePan(dx * outputWidth / rect.width, dy * outputHeight / rect.height) }
  const dragEnd = (event) => { if (dragRef.current && event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); dragRef.current = null }
  const wheel = (event) => { if (!activeCrop().image) return; event.preventDefault(); const crop = activeCrop(); updateActive({ zoom: Math.max(1, Math.min(3, Number((crop.zoom - event.deltaY * 0.001).toFixed(2)))) }) }

  function clickSlot(event) {
    if (layoutMode === 'single' || assignmentMode !== 'individual') return
    const rect = sheetRef.current.getBoundingClientRect(); const x = (event.clientX - rect.left) / rect.width * A4.width, y = (event.clientY - rect.top) / rect.height * A4.height
    const layout = sheetLayout()
    for (let index = 0; index < slotCount; index++) {
      const column = index % grid.columns, row = Math.floor(index / grid.columns); const sx = layout.startX + column * (layout.slotWidth + layout.gapX), sy = layout.startY + row * (layout.slotHeight + layout.gapY)
      if (x >= sx && x <= sx + layout.slotWidth && y >= sy && y <= sy + layout.slotHeight) { setActiveSlot(index); return }
    }
  }

  async function download(format) {
    const sheet = layoutMode !== 'single'; const crop = activeCrop()
    if (sheet ? (assignmentMode === 'group' ? !image : !slots.some((slot) => slot.image)) : !crop.image) { setError('Upload a photo before downloading.'); return }
    setExporting(true); setError('')
    if (sheet) drawSheet(); else drawSingle()
    const canvas = sheet ? sheetRef.current : singleRef.current
    canvas.toBlob(async (blob) => { if (!blob) { setError('Export failed. Please try again.'); setExporting(false); return }; const dpiBlob = format === 'jpg' ? await addJpgDpi(blob, DPI) : await addPngDpi(blob, DPI); const url = URL.createObjectURL(dpiBlob); const link = document.createElement('a'); link.href = url; link.download = sheet ? `photo-sheet-${slotCount}.${format}` : `passport-photo-${outputWidth}x${outputHeight}.${format}`; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url); setExporting(false) }, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.96)
  }

  function printSheet() {
    const sheet = layoutMode !== 'single'; const crop = activeCrop()
    if (sheet ? (assignmentMode === 'group' ? !image : !slots.some((slot) => slot.image)) : !crop.image) { setError('Upload a photo before printing.'); return }
    if (sheet) drawSheet(); else drawSingle()
    const canvas = sheet ? sheetRef.current : singleRef.current
    const url = canvas.toDataURL('image/png')
    const frame = document.createElement('iframe'); frame.style.position='fixed'; frame.style.right='0'; frame.style.bottom='0'; frame.style.width='0'; frame.style.height='0'; frame.style.border='0'; document.body.appendChild(frame)
    const printCss = `@page{size:${orientation === 'portrait' ? 'A4 portrait' : 'A4 landscape'};margin:0}@media print{html,body{width:100%;height:100%;margin:0!important;background:white}body{display:flex;align-items:center;justify-content:center}.photo{display:block;object-fit:contain;${sheet ? (orientation === 'portrait' ? 'width:210mm;height:297mm' : 'width:297mm;height:210mm') : 'max-width:100%;max-height:100%'}}${printTone === 'bw' ? '.photo{filter:grayscale(100%)}' : ''}}`
    frame.srcdoc = `<html><head><style>${printCss}</style></head><body>${Array.from({ length: copies }, () => '<img class="photo" src="'+url+'"/>').join('<div style="break-after:page"></div>')}</body></html>`
    frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1000) }
  }

  return <main className="min-h-screen bg-slate-100 text-slate-900"><div className="mx-auto grid min-h-screen max-w-[1180px] grid-cols-1 lg:grid-cols-[minmax(440px,1fr)_360px]">
    <section className="flex min-h-[520px] flex-col items-center justify-center border-b border-slate-200 bg-slate-50 p-5 lg:min-h-screen lg:border-r">
      <div className="mb-3 w-full max-w-[520px]"><div onDragEnter={(event)=>{event.preventDefault();setDragOver(true)}} onDragOver={(event)=>event.preventDefault()} onDragLeave={()=>setDragOver(false)} onDrop={(event)=>{event.preventDefault();setDragOver(false);loadFile(event.dataTransfer.files?.[0])}} className={`rounded-xl border-2 border-dashed px-4 py-3 text-center ${dragOver?'border-blue-500 bg-blue-50':'border-slate-300 bg-white'}`}><label className="cursor-pointer"><span className="block truncate text-sm font-semibold">{fileName || 'Drop a photo or choose file'}</span><span className="mt-1 block text-xs text-slate-400">JPG · PNG · WEBP · max 25 MB</span><input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event)=>loadFile(event.target.files?.[0])}/></label></div>{error&&<p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">{error}</p>}</div>
      {layoutMode === 'single' ? <div className="relative flex max-h-[calc(100vh-250px)] max-w-full items-center justify-center overflow-hidden bg-white shadow-xl ring-1 ring-slate-300 touch-none cursor-grab" style={{aspectRatio:`${outputWidth}/${outputHeight}`,width:`min(440px,78vw,calc((100vh - 250px)*${outputWidth}/${outputHeight}))`}} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onWheel={wheel}>{!activeCrop().image&&<span className="absolute text-sm text-slate-400">Live preview</span>}<canvas ref={singleRef} className="h-full w-full"/></div> : <canvas ref={sheetRef} onClick={clickSlot} onPointerDown={assignmentMode==='individual'?undefined:dragStart} onPointerMove={assignmentMode==='individual'?undefined:dragMove} onPointerUp={dragEnd} onWheel={wheel} className={`max-h-[calc(100vh-250px)] max-w-full bg-white shadow-xl ring-1 ring-slate-300 ${assignmentMode==='individual'?'cursor-pointer':'cursor-grab touch-none'}`} aria-label="Photo sheet preview" style={{aspectRatio:`${A4.width}/${A4.height}`,height:'min(720px,calc(100vh - 250px))',width:'auto'}}/>}
      <div className="mt-3 grid w-full max-w-[520px] grid-cols-2 gap-2"><button type="button" disabled={exporting} onClick={()=>download('jpg')} className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold">Download JPG</button><button type="button" disabled={exporting} onClick={()=>download('png')} className="rounded-lg bg-slate-900 px-4 py-3 text-sm font-bold text-white">Download PNG</button></div>
    </section>

    <aside className="bg-white p-5"><div className="mb-4 flex items-end justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Photo tool</p><h1 className="mt-1 text-lg font-bold">Passport Crop</h1></div><span className="text-xs font-semibold text-slate-400">300 DPI</span></div><div className="space-y-4">
      <section><h2 className="mb-2 text-sm font-bold">1. Size & Sheet Mode</h2><select value={preset} onChange={(event)=>setPreset(event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="passport">Passport · 413 × 531 px</option><option value="custom">Custom size</option></select>{preset==='custom'&&<div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Width px<input type="number" min="1" max="3000" value={customWidth} onChange={(event)=>setWidth(event.target.value)} className="mt-1 w-full rounded border px-2 py-1.5"/></label><label className="text-xs font-semibold">Height px<input type="number" min="1" max="3000" value={customHeight} onChange={(event)=>setHeight(event.target.value)} className="mt-1 w-full rounded border px-2 py-1.5"/></label><label className="col-span-2 flex gap-2 text-xs"><input type="checkbox" checked={lockAspect} onChange={(event)=>setLockAspect(event.target.checked)}/>Aspect lock</label></div>}<div className="mt-3 grid grid-cols-3 rounded-lg bg-slate-100 p-1"><button onClick={()=>changeLayout('single')} className={`rounded py-1.5 text-xs font-semibold ${layoutMode==='single'?'bg-white shadow':''}`}>Single</button><button onClick={()=>changeLayout('sheet8')} className={`rounded py-1.5 text-xs font-semibold ${layoutMode==='sheet8'?'bg-white shadow':''}`}>Sheet 8</button><button onClick={()=>changeLayout('sheet6')} className={`rounded py-1.5 text-xs font-semibold ${layoutMode==='sheet6'?'bg-white shadow':''}`}>Sheet 6</button></div>{layoutMode!=='single'&&<div className="mt-2 grid grid-cols-2 rounded-lg bg-slate-100 p-1"><button onClick={()=>setAssignmentMode('group')} className={`rounded py-1.5 text-xs font-semibold ${assignmentMode==='group'?'bg-white shadow':''}`}>Group (Same)</button><button onClick={()=>setAssignmentMode('individual')} className={`rounded py-1.5 text-xs font-semibold ${assignmentMode==='individual'?'bg-white shadow':''}`}>Individual (Per Slot)</button></div>}</section>
      <section className="border-t pt-4"><h2 className="mb-2 text-sm font-bold">2. Crop & Position</h2><div className="space-y-3"><Slider label="Pan X" value={Math.round(activeCrop().panX)} min={-100} max={100} onChange={(value)=>updateActive({panX:value})}/><Slider label="Pan Y" value={Math.round(activeCrop().panY)} min={-100} max={100} onChange={(value)=>updateActive({panY:value})}/><Slider label="Zoom" value={Number(activeCrop().zoom.toFixed(2))} min={1} max={3} step={0.01} suffix="×" onChange={(value)=>updateActive({zoom:value})}/></div></section>
      <section className="border-t pt-4"><div className="mb-2 flex justify-between"><h2 className="text-sm font-bold">3. Export & Direct Print</h2><button onClick={resetAdjustments} className="text-xs text-slate-500 underline">Reset</button></div><div className="space-y-3"><Slider label="Brightness" value={brightness} min={50} max={150} suffix="%" onChange={setBrightness}/><Slider label="Contrast" value={contrast} min={50} max={150} suffix="%" onChange={setContrast}/><div className="grid grid-cols-2 gap-2"><button onClick={()=>download('jpg')} className="rounded border border-slate-300 py-2 text-xs font-bold">Download JPG</button><button onClick={()=>download('png')} className="rounded bg-slate-900 py-2 text-xs font-bold text-white">Download PNG</button></div><div className="grid grid-cols-2 gap-2"><select value={orientation} onChange={(event)=>setOrientation(event.target.value)} className="rounded border px-2 py-2 text-xs"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select><select value={printTone} onChange={(event)=>setPrintTone(event.target.value)} className="rounded border px-2 py-2 text-xs"><option value="color">Color</option><option value="bw">B&amp;W</option></select></div><div className="flex items-center gap-2"><button onClick={printSheet} className="flex-1 rounded bg-blue-600 py-2.5 text-xs font-bold text-white">Print</button><select value={copies} onChange={(event)=>setCopies(Number(event.target.value))} className="rounded border px-2 py-2 text-xs"><option value="1">Copies: 1</option><option value="2">Copies: 2</option></select></div><p className="text-[10px] leading-4 text-slate-400">In the print dialog use 100% actual scale, zero margins, and your chosen copies.</p></div></section>
    </div></aside>
  </div></main>
}

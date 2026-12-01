export default function A4CanvasPreview({ front, back, adjustments, showGuides }) {
  const cardStyle = {
    filter: `brightness(${adjustments.brightness}) contrast(${adjustments.contrast})`,
  }

  const renderCard = (file, label) => (
    <div className="relative flex aspect-[85.6/54] w-[72%] items-center justify-center overflow-hidden rounded-[2px] bg-slate-100 shadow-sm">
      {file ? (
        <img src={URL.createObjectURL(file)} alt={`${label} card`} className="h-full w-full object-contain" style={cardStyle} />
      ) : (
        <span className="text-[clamp(8px,1.2vw,14px)] font-medium text-slate-400">{label} card</span>
      )}
      {showGuides && <div className="pointer-events-none absolute inset-0 border border-slate-500/60" />}
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-[520px] rounded-sm bg-white p-[5%] shadow-2xl ring-1 ring-slate-200" style={{ aspectRatio: '210 / 297' }}>
      <div className="flex h-full flex-col items-center justify-center gap-[3.5%]">
        {renderCard(front, 'FRONT')}
        {renderCard(back, 'BACK')}
      </div>
    </div>
  )
}

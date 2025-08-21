import { useState, useCallback, useEffect } from 'react'

function formatList(paths: string[]) {
  return paths.map((p, i) => `${i + 1}. ${p}`).join('\n')
}

export default function App() {
  const [hover, setHover] = useState(false)
  const [files, setFiles] = useState<string[]>([])
  const [dropped, setDropped] = useState<File[]>([])
  const [delay, setDelay] = useState(3000)
  const [quality, setQuality] = useState(20) // 1(lowest)..30(highest)
  const [status, setStatus] = useState<string>('')

  const onDrop = useCallback((ev: React.DragEvent) => {
    ev.preventDefault()
    setHover(false)
    const next: string[] = [...files]

    // Debug: log dataTransfer details
    const types = Array.from(ev.dataTransfer.types || [])
    const itemsArr = ev.dataTransfer.items ? Array.from(ev.dataTransfer.items) : []
    const itemsSummary = itemsArr.map((it) => ({ kind: it.kind, type: (it as any).type }))
    const filesLength = ev.dataTransfer.files?.length ?? 0
    const uriListDbg = ev.dataTransfer.getData('text/uri-list')
    const plainDbg = ev.dataTransfer.getData('text/plain')
    console.log('DROP DEBUG', { types, itemsSummary, filesLength, uriListDbg, plainDbg: plainDbg?.slice(0, 500) })

    let added = 0
    const items = ev.dataTransfer.items
    const droppedFiles: File[] = []
    const seen = new Set<string>()

    // Prefer DataTransfer.items; only fallback to files if items missing
    if (items && items.length) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i]
        if (it.kind === 'file') {
          const f = it.getAsFile() as any
          if (f) {
            const key = `${f.name}|${f.size}|${f.lastModified}`
            if (!seen.has(key)) {
              seen.add(key)
              droppedFiles.push(f as File)
            }
          }
          const filePath = (f as any)?.path as string | undefined
          if (filePath && !next.includes(filePath)) { next.push(filePath); added++ }
        }
      }
    } else {
      const fileList = ev.dataTransfer.files
      if (fileList && fileList.length) {
        for (let i = 0; i < fileList.length; i++) {
          const anyF: any = fileList[i]
          const f = fileList[i] as any
          const key = `${f.name}|${f.size}|${f.lastModified}`
          if (!seen.has(key)) {
            seen.add(key)
            droppedFiles.push(f as File)
          }
          const filePath = anyF?.path as string | undefined
          if (filePath && !next.includes(filePath)) { next.push(filePath); added++ }
        }
      }
    }

    // Fallback: parse text/uri-list (file:/// URIs) and text/plain
    if (added === 0) {
      const uriList = uriListDbg
      if (uriList) {
        const lines = uriList.split(/\r?\n/).filter(l => l && !l.startsWith('#'))
        for (const line of lines) {
          if (line.startsWith('file://')) {
            let p = decodeURI(line)
            // Strip scheme
            p = p.replace(/^file:\/\//, '')
            // On Windows file:///C:/...
            if (/^[A-Za-z]:\//.test(p) === false && p.startsWith('/')) {
              p = p.slice(1)
            }
            // Normalize slashes for Windows
            p = p.replace(/\//g, '\\')
            next.push(p)
            added++
          }
        }
      }
      if (added === 0) {
        const plain = plainDbg
        if (plain) {
          for (const candidate of plain.split(/\r?\n/)) {
            if (/^[A-Za-z]:\\/.test(candidate)) {
              next.push(candidate)
              added++
            }
          }
        }
      }
    }

    if (added > 0) {
      setFiles(next)
      setDropped(prev => [...prev, ...droppedFiles])
      setStatus(`Added ${added} file(s). types=${types.join(',')} files=${filesLength}`)
    } else if (droppedFiles.length > 0) {
      // We have File objects but no absolute paths; we will encode via buffers
      setDropped(prev => [...prev, ...droppedFiles])
      setStatus(`Captured ${droppedFiles.length} dropped file(s) via buffers. types=${types.join(',')} files=${filesLength}`)
    } else {
      setStatus(`No file paths detected. types=${types.join(',')} files=${filesLength}. See console for DROP DEBUG.`)
    }
  }, [files])

  const onDragOver = (ev: React.DragEvent) => { ev.preventDefault(); setHover(true) }
  const onDragLeave = () => setHover(false)

  // Prevent the page from navigating on drop outside the dropzone
  useEffect(() => {
    const prevent = (e: DragEvent) => { e.preventDefault(); e.stopPropagation() }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  const clear = () => { setFiles([]); setDropped([]) }

  const scaleFromQuality = (q:number) => {
    const qq = Math.min(30, Math.max(1, q))
    const step = 0.6/29 // 0.4..1.0 range across 29 steps
    return Math.max(0.4, Math.min(1.0, 0.4 + (qq-1)*step))
  }
  const estimateSizeKB = () => {
    const s = scaleFromQuality(quality)
    // Rough estimate: scale affects pixels ~ s^2, apply exponent to bias; cap at 150KB
    const est = Math.round(150 * Math.pow(s, 1.6))
    return Math.max(10, Math.min(150, est))
  }

  const make = async () => {
    setStatus('Creating GIF...')
    try {
      // Prefer buffer path for cross-platform reliability
      if (dropped.length > 0) {
        const frames: { name: string; data: ArrayBuffer }[] = []
        for (const f of dropped) {
          if (!/^image\/(png|jpe?g)$/i.test((f as any).type)) continue
          const buf = await f.arrayBuffer()
          frames.push({ name: (f as any).name, data: buf })
        }
        if (frames.length === 0) throw new Error('No image frames to encode')
        if (!window.api || typeof (window as any).api.makeGifFromBuffers !== 'function') {
          console.error('API bridge missing makeGifFromBuffers. window.api =', (window as any).api)
          throw new Error('Renderer-preload out of sync. Please stop and restart "npm run dev" to reload preload.cjs')
        }
        const res = await (window as any).api.makeGifFromBuffers(frames, delay, quality, 150)
        setStatus(`Saved: ${res.outPath}`)
        return
      }
      if (files.length > 0) {
        const res = await window.api.makeGif(files, delay, quality, 150)
        setStatus(`Saved: ${res.outPath}`)
        return
      }
      setStatus('No files to process')
    } catch (e:any) {
      setStatus(`Error: ${e.message || String(e)}`)
    }
  }

  return (
    <div className="app">
      <div className="header"><img src="./logo.jpg" alt="Logo" /> GIF Maker</div>
      <div className="content">
        <div
          className={`dropzone ${hover ? 'hover' : ''}`}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 10, boxSizing: 'border-box' }}>
            <div style={{fontSize: 18, fontWeight: 600, textAlign: 'center'}}>Drop images here</div>
            <div style={{opacity: .8, textAlign: 'center', marginBottom: 8}}>(PNG/JPEG). Ordered by drop order.</div>
            <div className="controls" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'center' }}>
              <button onClick={make} disabled={!(files.length || dropped.length)}>Create GIF</button>
              <button onClick={clear} disabled={!(files.length || dropped.length)}>Clear</button>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                Frame delay (ms):
                <input type="number" min={10} step={10} value={delay} onChange={e => setDelay(parseInt(e.target.value || '0') || 0)} />
              </label>
              <label style={{ marginLeft: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                Quality (1=lowest, 30=highest):
                <input style={{ width: 200 }} type="range" min={1} max={30} step={1} value={quality} onChange={e => setQuality(parseInt(e.target.value || '10'))} />
                <span>{quality}</span>
              </label>
              <span style={{ marginLeft: 12, opacity: .8 }}>Est size: ~{estimateSizeKB()}KB (max 150KB)</span>
            </div>
            <div className="status">{status}</div>
          </div>
        </div>
        <div className="sidebar">
          {files.length ? formatList(files) : dropped.length ? `Buffered files:\n${dropped.map((f:any,i)=>`${i+1}. ${f.name}`).join('\n')}` : ''}
        </div>
      </div>
    </div>
  )
}


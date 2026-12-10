// Turns an uploaded photo or PDF into plain text, entirely in the browser. The OCR engine and PDF reader are
// loaded only when someone presses Scan. Tesseract downloads its English language data (about 10 MB, cached by
// the browser afterwards) from a public CDN; the picture itself never leaves the device.
const MAX_PDF_PAGES = 5

async function pdfToCanvases(file) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const out = []
  for (let i = 1; i <= Math.min(pdf.numPages, MAX_PDF_PAGES); i++) {
    const page = await pdf.getPage(i)
    const viewport = page.getViewport({ scale: 2 })
    const c = document.createElement('canvas')
    c.width = viewport.width; c.height = viewport.height
    await page.render({ canvasContext: c.getContext('2d'), viewport }).promise
    out.push(c)
  }
  return out
}

// Small or faint photos read badly, so enlarge them and flatten to grey with a little extra contrast before OCR.
const TARGET_WIDTH = 2200
async function enhance(file) {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(3, Math.max(1, TARGET_WIDTH / bmp.width))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.imageSmoothingQuality = 'high'; ctx.filter = 'grayscale(1) contrast(1.35)'
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    return c
  } catch { return file }
}

export async function readText(file, onProgress = () => {}) {
  const { createWorker } = await import('tesseract.js')
  let page = 0, pages = 1
  const worker = await createWorker('eng', 1, { logger: (m) => { if (m.status === 'recognizing text') onProgress(Math.min(0.99, (page + m.progress) / pages)) } })
  try {
    const inputs = file.type === 'application/pdf' ? await pdfToCanvases(file) : [await enhance(file)]
    pages = inputs.length
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' })
    let text = ''
    for (; page < inputs.length; page++) text += (await worker.recognize(inputs[page])).data.text + '\n'
    return text
  } finally { await worker.terminate() }
}

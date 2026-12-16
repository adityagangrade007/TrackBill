// Helpers that work in the browser and inside the Android app (an embedded WebView can't print or download blobs by itself).
const bridge = () => (typeof window !== 'undefined' ? window.TrackBillAndroid : undefined)
export const inApp = () => !!bridge()

export function printPage() {
  const b = bridge()
  if (b) b.print(document.title || 'TrackBill'); else window.print()
}

export async function saveBlob(blob, name) {
  const b = bridge()
  if (b) {
    const data = await new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result).split(',')[1] || '')
      r.onerror = () => reject(new Error('Could not read the file'))
      r.readAsDataURL(blob)
    })
    b.saveFile(name, blob.type || 'application/octet-stream', data)
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

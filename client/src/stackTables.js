// On phones, wide tables turn into stacked cards (see ".tbl:not(.keep)" in styles.css).
// The cards need each cell's column title, so copy it from the header onto every cell as data-label.
export function labelTables(root = document) {
  root.querySelectorAll('.tbl:not(.keep) table, table.lines, .paper table').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim())
    if (!heads.length) return
    t.querySelectorAll('tbody tr').forEach((tr) => {
      let i = 0
      for (const td of tr.children) {
        const label = heads[i] || ''
        if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label)
        i += td.colSpan || 1
      }
    })
  })
}

export function watchTables() {
  let queued = false
  const run = () => { queued = false; labelTables() }
  const mo = new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } })
  mo.observe(document.body, { childList: true, subtree: true })
  run()
  return () => mo.disconnect()
}

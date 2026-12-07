import Icon from './Icon'

// "Showing 1-25 of 130" with Previous / Next. Hidden when everything fits on one page.
export default function Pager({ page, size, total, onPage, loading }) {
  if (total <= size) return null
  const last = Math.max(0, Math.ceil(total / size) - 1)
  const from = page * size + 1, to = Math.min(total, (page + 1) * size)
  return (
    <div className="pager noprint">
      <span className="muted small">{total > 0 && page <= last ? `Showing ${from}–${to} of ${total}` : `${total} in total`}</span>
      <div className="row">
        <button className="btn sm" disabled={page === 0 || loading} onClick={() => onPage(Math.min(page - 1, last))}><Icon name="left" size={14} /> Previous</button>
        <span className="small muted">Page {Math.min(page, last) + 1} of {last + 1}</span>
        <button className="btn sm" disabled={page >= last || loading} onClick={() => onPage(page + 1)}>Next <Icon name="right" size={14} /></button>
      </div>
    </div>
  )
}

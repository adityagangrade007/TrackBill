import { useEffect, useState } from 'react'
import { api } from './api'

// Fetches `url` and returns { data, error, reload }. Data is null while a new url is loading.
export function useApi(url) {
  const [state, setState] = useState({ url: null, data: null, error: '' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!url) return undefined // nothing to fetch (e.g. the section is locked on this plan)
    let live = true
    api.get(url)
      .then((data) => live && setState({ url, data, error: '' }))
      .catch((e) => live && setState({ url, data: null, error: e.message }))
    return () => { live = false }
  }, [url, tick])
  const current = state.url === url
  return { data: current ? state.data : null, error: current ? state.error : '', reload: () => setTick((t) => t + 1) }
}

export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

// Paged list: returns { data, total, sum, loading, error, reload }. Keeps the previous page on screen while the next one loads.
export function usePaged(url, page, size = 25) {
  const full = `${url}${url.includes('?') ? '&' : '?'}limit=${size}&offset=${page * size}`
  const [state, setState] = useState({ url: null, data: null, total: 0, sum: 0, error: '' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    api.getPaged(full)
      .then((r) => live && setState({ url: full, ...r, error: '' }))
      .catch((e) => live && setState((p) => ({ ...p, url: full, error: e.message })))
    return () => { live = false }
  }, [full, tick])
  return { data: state.data, total: state.total, sum: state.sum, error: state.url === full ? state.error : '', loading: state.url !== full, reload: () => setTick((t) => t + 1) }
}

// Current page that goes back to the first page whenever `key` (type + filters) changes.
export function usePage(key) {
  const [s, setS] = useState({ key, page: 0 })
  if (s.key !== key) setS({ key, page: 0 }) // adjust state while rendering, per React's "derived state" pattern
  return [s.key === key ? s.page : 0, (page) => setS({ key, page })]
}

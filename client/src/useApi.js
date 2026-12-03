import { useEffect, useState } from 'react'
import { api } from './api'

// Fetches `url` and returns { data, error, reload }. Data is null while a new url is loading.
export function useApi(url) {
  const [state, setState] = useState({ url: null, data: null, error: '' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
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

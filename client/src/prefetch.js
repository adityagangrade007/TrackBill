// Quietly downloads the code for the other screens right after the app shell appears, so moving between
// sidebar pages never waits on the network. Each import() resolves to the same chunk the router uses.
const loaders = [
  () => import('./pages/Dashboard'), () => import('./pages/Parties'), () => import('./pages/Items'), () => import('./pages/DocList'),
  () => import('./pages/DocForm'), () => import('./pages/DocView'), () => import('./pages/Expenses'), () => import('./pages/Payments'),
  () => import('./pages/Reports'), () => import('./pages/Settings'), () => import('./pages/Statement'),
]

export function prefetchScreens() {
  const run = () => loaders.forEach((load) => load().catch(() => {}))
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 })
  else setTimeout(run, 1500)
}

// Build-time configuration (Vite env). Never put secrets here: the bundle is public.

let token = ''
try {
  token = sessionStorage.getItem('glance.session') ?? ''
} catch {
  /* private webview */
}
export function setSessionToken(value: string) {
  token = value
  try {
    if (value) sessionStorage.setItem('glance.session', value)
    else sessionStorage.removeItem('glance.session')
  } catch {
    /* memory only */
  }
}
export const config = {
  /** Empty in development: Vite proxies /api to the local Worker. */
  apiUrl: (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '',
  get appToken() {
    return token
  },
  pollMs: 4_000,
  /** Hosted demo: the API runs in the page (see api/client.ts). Never set for a real deployment. */
  localDemo: import.meta.env.VITE_LOCAL_DEMO === '1',
} as const

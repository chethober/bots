// Match the production tgcloud isolate: these globals are missing there.
for (const name of ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'URL', 'URLSearchParams', 'atob', 'btoa', 'AbortController']) {
  try { delete globalThis[name]; } catch { globalThis[name] = undefined; }
}
if (typeof globalThis.setTimeout === 'function' || typeof globalThis.URL === 'function') {
  throw new Error('failed to strip runtime globals');
}

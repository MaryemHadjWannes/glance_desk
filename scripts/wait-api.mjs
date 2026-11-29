#!/usr/bin/env node
// Waits for the local API before starting the app, so the first page load does not hit a
// closed port (the "ECONNREFUSED 127.0.0.1:8787" lines). Gives up quietly after 30 s.
const url = process.argv[2] ?? 'http://127.0.0.1:8787/api/health'
const deadline = Date.now() + 30_000
while (Date.now() < deadline) {
  try {
    if ((await fetch(url)).ok) process.exit(0)
  } catch {
    // not up yet
  }
  await new Promise(r => setTimeout(r, 300))
}
console.warn(`API not reachable at ${url} after 30 s: starting the app anyway.`)

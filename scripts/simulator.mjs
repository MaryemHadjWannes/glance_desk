import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const entry = require.resolve('@evenrealities/evenhub-simulator/bin/index.js')
const args = [entry, 'http://localhost:5173']
if (process.env.GLANCE_SIM_PORT) args.push('--automation-port', process.env.GLANCE_SIM_PORT)
const child = spawnSync(process.execPath, args, { stdio: 'inherit' })
if (child.error) console.error(child.error.message)
process.exitCode = child.status ?? 1

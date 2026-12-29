import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const require = createRequire(import.meta.url)
const electron = require('electron')
const suites = [
  'test-network-security.cjs',
  'test-data-integrity.cjs',
  'test-import-backup.cjs',
  'test-customer-prescriptions.cjs',
  'test-reports-settings.cjs',
  'test-data-audit.cjs',
  'test-stockchecks-reconciliation.cjs'
  ,'test-scan-integrity.cjs'
  ,'test-camera-captures.cjs'
  ,'test-scan-images.cjs'
  ,'test-live-scan.cjs'
  ,'test-ocr-algorithms.cjs'
  ,'test-app-resilience.cjs'
]
for (const suite of suites) {
  const network = suite === 'test-network-security.cjs'
  const env = { ...process.env }
  if (network) delete env.ELECTRON_RUN_AS_NODE
  else env.ELECTRON_RUN_AS_NODE = '1'
  console.log(`\n[security] ${suite}`)
  const code = await new Promise((resolve, reject) => {
    const child = spawn(network ? process.execPath : electron, [join(root, 'scripts', suite)], {
      cwd: root, stdio: 'inherit', shell: false, windowsHide: true, env
    })
    child.on('error', reject)
    child.on('exit', (exitCode, signal) => resolve(signal ? 1 : exitCode ?? 1))
  })
  if (code !== 0) process.exit(code)
}
console.log('\nAll security regression suites passed; no live customer database was used.')

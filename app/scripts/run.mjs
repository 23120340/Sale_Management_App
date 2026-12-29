import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// VSCode / Claude Code tiêm biến ELECTRON_RUN_AS_NODE=1 vào terminal,
// khiến Electron chạy như Node và app không mở được. Gỡ trước khi chạy.
delete process.env.ELECTRON_RUN_AS_NODE

const args = process.argv.slice(2)
if (!['dev', 'preview'].includes(args[0])) throw new Error('Chỉ hỗ trợ dev hoặc preview')
const cli = fileURLToPath(new URL('../node_modules/electron-vite/bin/electron-vite.js', import.meta.url))
const child = spawn(process.execPath, [cli, ...args], {
  stdio: 'inherit',
  shell: false,
  windowsHide: true,
  env: process.env
})
child.on('exit', (code) => process.exit(code ?? 0))
child.on('error', error => { console.error(error); process.exitCode = 1 })

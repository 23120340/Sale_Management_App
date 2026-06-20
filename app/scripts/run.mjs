import { spawn } from 'node:child_process'

// VSCode / Claude Code tiêm biến ELECTRON_RUN_AS_NODE=1 vào terminal,
// khiến Electron chạy như Node và app không mở được. Gỡ trước khi chạy.
delete process.env.ELECTRON_RUN_AS_NODE

const args = process.argv.slice(2)
const child = spawn(`electron-vite ${args.join(' ')}`, {
  stdio: 'inherit',
  shell: true,
  env: process.env
})
child.on('exit', (code) => process.exit(code ?? 0))

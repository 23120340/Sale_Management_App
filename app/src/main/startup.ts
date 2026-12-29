import { app } from 'electron'
import { needsRecovery, startupErrorText } from './lib/startupError'
import { assertDataFilePresent, newestUsableBackup, recoverDataFile } from './lib/startupRecovery'
import { loadNetworkConfig, requestNetworkSetup } from './network/config'
import { initDataLayer, teardownDataLayer } from './network/lifecycle'
import { showMessageBox, showOpenDialog } from './lib/dialogs'

type Action = 'retry' | 'setup' | 'recover' | 'choose' | 'empty' | 'quit'

async function ask(detail: string, choices: [string, Action][]): Promise<Action> {
  const { response } = await showMessageBox({
    type: 'error', title: 'Quản lý Mắt Kính', message: 'Chưa mở được dữ liệu cửa hàng', detail,
    buttons: choices.map(([label]) => label), defaultId: 0, cancelId: choices.length - 1, noLink: true
  })
  return choices[response]?.[1] ?? 'quit'
}

async function chooseBackupFile(): Promise<string | null> {
  const { canceled, filePaths } = await showOpenDialog({
    title: 'Chọn tệp sao lưu để phục hồi', properties: ['openFile'], filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
  })
  return canceled ? null : filePaths[0] ?? null
}

/** Không mở được dữ liệu hoặc cổng mạng: nói rõ lý do, giữ nguyên thiết lập, và cho dùng bản sao lưu khi tệp dữ liệu hỏng. */
export async function openDataLayer(isQuitting: () => boolean): Promise<boolean> {
  let recoverFrom: string | null = null, acceptEmpty = false
  for (;;) {
    const { mode } = loadNetworkConfig()
    try {
      if (recoverFrom) {
        const source = recoverFrom
        recoverFrom = null
        await recoverDataFile(source)
      }
      if (!acceptEmpty && (mode === 'server' || mode === 'standalone')) await assertDataFilePresent()
      await initDataLayer()
      return true
    } catch (error) {
      console.error('[Khởi tạo thất bại]', error)
      await teardownDataLayer()
      if (isQuitting()) return false
      const reason = startupErrorText(error)
      let action: Action, backup: Awaited<ReturnType<typeof newestUsableBackup>> = null
      if (!needsRecovery(error)) {
        // Cửa hàng một máy không có kết nối nào để thiết lập.
        const setup: [string, Action][] = mode === 'standalone' ? [] : [['Thiết lập lại kết nối', 'setup']]
        action = await ask(`${reason}\n\nDữ liệu và thiết lập đã lưu vẫn được giữ nguyên.`,
          [['Thử lại', 'retry'], ...setup, ['Thoát', 'quit']])
      } else {
        backup = await newestUsableBackup().catch(() => null)
        const again: [string, Action] = (error as { code?: string }).code === 'DATA_FILE_MISSING' ? ['Mở dữ liệu trống', 'empty'] : ['Thử lại', 'retry']
        action = backup
          ? await ask(`${reason}\n\nBản sao lưu gần nhất: ${backup.time}. Đơn bán và phiếu nhập sau lúc đó phải nhập lại.`,
              [['Dùng bản sao lưu', 'recover'], again, ['Thoát', 'quit']])
          : await ask(`${reason}\n\nMáy này không còn bản sao lưu dùng được. Nếu đã sao lưu ra USB, hãy cắm USB rồi chọn tệp.`,
              [['Chọn tệp sao lưu', 'choose'], again, ['Thoát', 'quit']])
      }
      if (action === 'recover') recoverFrom = backup!.path
      else if (action === 'choose') recoverFrom = await chooseBackupFile()
      else if (action === 'empty') acceptEmpty = true
      else if (action === 'setup') { requestNetworkSetup(); return true }
      else if (action === 'quit') { app.quit(); return false }
    }
  }
}

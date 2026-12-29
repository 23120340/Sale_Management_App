let active = false
let snapshot: Promise<void> | null = null
const idleWaiters: (() => void)[] = []

/** Chỉ đúng khi dữ liệu đang bị khóa (phục hồi, nhập, xóa, sao lưu tay); bản sao tự động không khóa bán hàng. */
export function isDatabaseMaintenanceActive(): boolean {
  return active
}

export async function waitForDatabaseMaintenance(): Promise<void> {
  if (snapshot) await snapshot
  if (active) await new Promise<void>((resolve) => idleWaiters.push(resolve))
}

/** Async snapshots and file replacement must not interleave with IPC writes. */
export async function withDatabaseMaintenance<T>(operation: () => Promise<T>): Promise<T> {
  if (active) throw new Error('Dữ liệu đang được sao lưu/phục hồi/nhập. Vui lòng thử lại.')
  active = true
  try {
    if (snapshot) await snapshot
    return await operation()
  } finally {
    active = false
    for (const resolve of idleWaiters.splice(0)) resolve()
  }
}

/**
 * Bản sao tự động chạy nền trong lúc bán hàng: SQLite sao chép trên cùng một kết nối nên mọi thay đổi giữa chừng
 * được ghi luôn vào bản sao. Thao tác khóa dữ liệu và việc đóng app vẫn phải chờ nó xong.
 */
export async function withBackgroundSnapshot<T>(operation: () => Promise<T>): Promise<T> {
  if (active || snapshot) throw new Error('Đang có thao tác sao lưu hoặc cập nhật dữ liệu khác')
  const running = operation()
  const settled = running.then(() => undefined, () => undefined)
  snapshot = settled
  void settled.then(() => { snapshot = null })
  return running
}

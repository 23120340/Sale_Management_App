/** Lỗi của tệp dữ liệu, viết cho người bán hàng đọc. */
export const DATA_ERRORS = {
  damaged: 'Tệp dữ liệu bị hỏng.',
  full: 'Ổ đĩa đã đầy. Hãy xóa bớt tệp rồi thử lại.',
  busy: 'Tệp dữ liệu đang được chương trình khác mở. Hãy đóng chương trình đó rồi thử lại.',
  unreadable: 'Không đọc/ghi được tệp dữ liệu. Kiểm tra ổ đĩa và phần mềm diệt virus.'
}

/** Khi app đang mở thì chỉ luôn chỗ bấm. */
export const DAMAGED_WHILE_OPEN = `${DATA_ERRORS.damaged} Vào Cài đặt, bấm “Phục hồi từ tệp sao lưu”.`

const SQLITE_MESSAGES: [RegExp, string][] = [
  [/(?:SqliteError: )?(?:database disk image is malformed|file is not a database)/g, DAMAGED_WHILE_OPEN],
  [/(?:SqliteError: )?database or disk is full/g, DATA_ERRORS.full],
  [/(?:SqliteError: )?database (?:table )?is locked/g, DATA_ERRORS.busy],
  [/(?:SqliteError: )?(?:disk I\/O error|unable to open database file|attempt to write a readonly database)/g, DATA_ERRORS.unreadable]
]

/** SQLite chỉ báo bằng tiếng Anh: thay đúng đoạn đó, giữ phần còn lại của câu. */
export function explainDataError(message: string): string {
  return SQLITE_MESSAGES.reduce((text, [pattern, reason]) => text.replace(pattern, reason), message)
}

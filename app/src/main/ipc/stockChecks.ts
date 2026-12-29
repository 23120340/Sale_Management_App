import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { referenceId } from '../lib/mutationValidation'
import { ensureStockCheckSchema, saveStockCheck, stockCheckItems } from '../lib/stockChecks'

export function registerStockChecks(): void {
  ensureStockCheckSchema(rawDb())
  ipcMain.handle('stockcheck:items',() => stockCheckItems(rawDb()))
  ipcMain.handle('stockcheck:list',() => rawDb().prepare(`SELECT sc.*,COUNT(l.id) lineCount,SUM(CASE WHEN l.difference<>0 THEN 1 ELSE 0 END) differenceCount
    FROM stock_checks sc LEFT JOIN stock_check_lines l ON l.check_id=sc.id GROUP BY sc.id ORDER BY sc.id DESC LIMIT 100`).all())
  ipcMain.handle('stockcheck:get',(_e,id) => {
    const db = rawDb(), checkId = referenceId(db,'stock_checks',id,'phiếu kiểm hàng',false)!
    return { check:db.prepare('SELECT * FROM stock_checks WHERE id=?').get(checkId),lines:db.prepare('SELECT * FROM stock_check_lines WHERE check_id=? ORDER BY id').all(checkId) }
  })
  ipcMain.handle('stockcheck:save',(_e,value) => saveStockCheck(rawDb(),value))
}

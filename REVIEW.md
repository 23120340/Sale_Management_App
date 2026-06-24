# Báo cáo rà soát ứng dụng Quản lý Mắt Kính

> Ngày rà soát: 2026-06-24 · Phạm vi: toàn bộ `app/src` (main process, renderer, luồng dữ liệu).
> Cách dùng: sửa dần theo thứ tự ưu tiên, đánh dấu `[x]` khi xong.

**Mức độ:** 🔴 Nghiêm trọng · 🟡 Trung bình · 🟢 Cải tiến

---

## 🔴 Nghiêm trọng

- [x] ✅ **R1 — Tồn tròng bị "lệch & hồi sinh" sau khi bán** *(đã sửa 2026-06-24)*
  - File: `src/main/ipc/sales.ts` (`sales:create`), `src/main/ipc/lens.ts` (`resyncTrongInventory`).
  - Vấn đề: khi bán tròng, code trừ thẳng `inventory` **đồng thời** trừ `lens_stock`. Nhưng mọi nơi khác coi `inventory = SUM(lens_stock)` (resync). Lệnh trừ `lens_stock` so khớp `sph/cyl` bằng **chuỗi thô**, lại có nhánh fallback lấy số độ gõ tay từ đơn kính → dễ trừ trượt `lens_stock` trong khi `inventory` vẫn giảm. Lần `lens:setStock` sau resync sẽ đẩy tồn về như chưa bán.
  - Sửa: với tròng, **chỉ trừ `lens_stock`** rồi `resyncTrongInventory(productId)`; so khớp số độ bằng `CAST(... AS REAL)`. Không trừ `inventory` trực tiếp cho tròng.

- [x] ✅ **R2 — Không chặn tồn âm** *(đã sửa 2026-06-24 — kẹp `MAX(0, …)` ở inventory & lens_stock khi bán)*
  - File: `src/main/ipc/sales.ts`, `stockin.ts`, `lens.ts`.
  - Vấn đề: `quantity = quantity - ?` không có sàn 0; bán/điều chỉnh quá tồn → số âm, làm sai báo cáo tồn & `dashboard.stockValue`.
  - Sửa: kẹp `MAX(0, quantity - ?)` (và/hoặc kiểm tra đủ tồn trước khi commit).

- [x] ✅ **R3 — Ngày bán/lọc theo giờ UTC** *(đã sửa 2026-06-24 — thêm `localISO()` và thay mọi `toISOString().slice(0,10)`)*
  - File: `src/renderer/.../Sales.tsx` (date checkout) + helper `iso()` ở `Reports.tsx`, `Exports.tsx`, `Dashboard.tsx`, `SalesHistory.tsx`, `StockIn.tsx`.
  - Vấn đề: `new Date().toISOString()` là UTC. Đơn bán trước 07:00 (giờ VN, UTC+7) bị tính sang **ngày hôm trước** → lệch báo cáo theo ngày.
  - Sửa: dùng hàm tạo ngày theo giờ địa phương (`localISO`).

---

## 🟡 Trung bình

- [ ] **M1 — Doanh thu "Tất cả" vs "Gọng + Tròng" không khớp khi có giảm giá**
  - File: `src/main/ipc/reports.ts`. Tab tất cả dùng `SUM(final_total)` (đã trừ discount), tab theo loại dùng `SUM(ii.amount)` (chưa trừ). Dữ liệu import hiện khớp, nhưng bán POS có giảm giá / nhiều dòng sẽ lệch.
  - Sửa: thống nhất một định nghĩa doanh thu (nên tính theo `ii.amount` cho mọi tab, xử lý discount riêng).

- [x] ✅ **M2 — Xóa sản phẩm / khách hàng không hỏi xác nhận** *(đã sửa 2026-06-24 — thêm `confirm()` ở Products & Customers)*
  - File: `Products.tsx`, `Customers.tsx` (chỉ có toast hoàn tác 7s). Nhà cung cấp lại có `confirm()` → không nhất quán, dễ xóa nhầm.
  - Sửa: thêm hộp xác nhận trước khi xóa cho nhất quán.

- [x] ✅ **M3 — `sales:create` & `checkout()` thiếu try/catch** *(đã sửa 2026-06-24 — backend trả `{error}`, UI toast lỗi)*
  - File: `src/main/ipc/sales.ts`, `src/renderer/.../Sales.tsx`. Lỗi giữa chừng làm vỡ IPC, người bán không thấy báo lỗi; cart không phản hồi.
  - Sửa: bọc try/catch, trả `{error}` ở backend; toast lỗi ở UI.

- [x] ✅ **M4 — Cảnh báo vượt tồn dùng tổng tồn, không theo từng độ** *(đã sửa 2026-06-24 — `availFor()` theo độ + chặn SL âm/NaN)*
  - File: `Sales.tsx`. Có thể bán quá 1 độ cụ thể (vd còn 1 miếng Cận −2.50) mà không cảnh báo vì `l.stock` là tổng mọi độ.
  - Sửa: kiểm tra tồn theo độ đã chọn cho dòng tròng.

- [x] ✅ **M5 — Toast "Chưa giao kính" luôn sai** *(đã sửa 2026-06-24 — lưu `wasDelivered` trước `resetAll()`)*
  - File: `Sales.tsx` (`checkout`). Gọi `resetAll()` (đặt lại `delivered=true`) **trước** khi toast đọc biến `delivered`.
  - Sửa: lưu `delivered` vào biến cục bộ trước `resetAll()`.

- [x] ✅ **M6 — Chip lọc nhanh ở Báo cáo không tự tải lại** *(đã sửa 2026-06-24 — effect phụ thuộc cả `from/to`)*
  - File: `Reports.tsx`. Bấm "7 ngày / Tháng này" chỉ đổi ô ngày, phải bấm thêm "Xem báo cáo" (khác Trang chủ).
  - Sửa: cho `quick()` gọi `load()` hoặc đưa `from/to` vào effect tự tải.

- [x] ✅ **M7 — Chuông thông báo "sắp hết (≤1)" cứng** *(đã sửa 2026-06-24 — đọc ngưỡng từ Cài đặt, hiển thị động)*
  - File: `Topbar.tsx`, `system.ts` (`notifications:recent`). Không đọc `lowStockThreshold` trong Cài đặt → lệch với trang Sản phẩm; còn đếm cả tồn âm.
  - Sửa: đọc ngưỡng từ settings; lọc `quantity > 0`.

- [ ] **M8 — Gán nhầm công ty cho doanh thu xuất gọng**
  - File: `import.ts` (`importSalesXuat` dùng `findBySku2` bỏ qua công ty). Hai công ty cùng brand+chất liệu+giá có thể bị gán nhầm khi phân bổ doanh thu theo công ty (tổng vẫn đúng).
  - Sửa: ưu tiên khớp theo công ty; không fallback bỏ công ty, hoặc gắn supplier của hóa đơn.

- [ ] **M9 — `worstSellers` đếm tồn phồng theo số variant**
  - File: `reports.ts`. `SUM(i.quantity)` sau JOIN products→variants→inventory có thể nhân lên.
  - Sửa: tính tồn bằng subquery tương quan trên product (giống `products:list`).

---

## 🟢 Cải tiến

- [ ] **C1 — Gom hàm/dữ liệu lặp** `fmtPow`, định dạng ngày local, bảng `SOURCE_LABEL` (đang lặp & lệch giữa `Sales/Reports/Exports/SalesHistory/LensStockModal`) vào `lib/format.ts`.
- [x] ✅ **C2 — `data:reset` chưa chạy trong transaction** *(đã sửa 2026-06-24 — bọc `db.transaction` + trả lỗi)*
- [ ] **C3 — `Modal` thiếu focus-trap / `aria-modal`, đóng khi bấm nền** lúc đang nhập form (rủi ro mất dữ liệu).
- [ ] **C4 — Drizzle `schema.ts` lệch với `schema.sql`/migrate** (thiếu `supplier_id`, `delivered`, `source`, `is_official`, `lens_type`...). Hiện không lỗi vì dùng `rawDb()`, nhưng nên đồng bộ.
- [ ] **C5 — `paid` mặc định = `finalTotal` cả khi chưa giao** (`sales.ts`) → sai công nợ nếu dùng sau; nên tách `paid` theo trạng thái.
- [ ] **C6 — `cleanNum` gộp biểu thức `+`** (`import.ts`) có thể cộng nhầm nếu ô chứa dấu `+` (vd số điện thoại lọt cột giá).
- [ ] **C7 — Hóa đơn (Receipt) đa tròng** nên ghi rõ mắt (Trái/Phải) và số độ cho từng dòng.
- [ ] **C8 — `VariantPicker` không reset bộ lọc khi đổi gọng/tròng** ở màn Bán hàng (lọc cũ còn sót).

---

## Nhật ký sửa

| Ngày | Mục | Ghi chú |
|------|-----|---------|
| 2026-06-24 | R1, R2, R3, M3, M5 | Sửa luồng tồn tròng (resync + CAST + chặn âm), ngày local, try/catch bán hàng, toast giao kính. Đã typecheck + build + kiểm thử headless. |
| 2026-06-24 | M2, M4, M6, M7, C2 | Xác nhận khi xóa; cảnh báo vượt tồn theo độ + chặn SL âm; Báo cáo tự tải khi đổi ngày; chuông đọc ngưỡng Cài đặt; reset bọc transaction. |

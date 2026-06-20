# Quản lý Mắt Kính — Ứng dụng Desktop

Phần mềm quản lý bán hàng cho cửa hàng mắt kính. Chạy **offline** trên máy tính Windows,
đóng gói thành **bộ cài đặt `.exe`** để cài cho máy khác mà không cần cài môi trường lập trình.

## Công nghệ

- **Electron** + **electron-vite** (đóng gói desktop)
- **React + TypeScript + Tailwind CSS** (giao diện, font Vina Sans + Montserrat nhúng offline)
- **SQLite** (`better-sqlite3`) + **Drizzle ORM** (dữ liệu lưu local)
- TanStack Table, Recharts, React Hook Form/Zod, SheetJS (dùng dần ở các giai đoạn sau)

## Yêu cầu môi trường (máy lập trình)

- Node.js ≥ 18 (đang dùng Node 24)
- Windows + Visual Studio Build Tools (C++) — để biên dịch `better-sqlite3`

## Lệnh

> ⚠️ Cài đặt 2 bước (vì `better-sqlite3` là native module — chỉ build cho Node của Electron,
> KHÔNG build cho Node hệ thống; tránh lỗi trên Node 24).

```bash
npm install --ignore-scripts   # 1) cài thư viện, BỎ QUA các script build native
npm run setup                  # 2) tải Electron + build better-sqlite3 cho đúng ABI của Electron

npm run dev        # chạy thử ở chế độ phát triển (hot reload)
npm run typecheck  # kiểm tra kiểu TypeScript
npm run build      # biên dịch main/preload/renderer ra thư mục out/
npm run build:win  # đóng gói bộ cài .exe vào thư mục dist/
```

Nếu đổi phiên bản Electron, chạy lại: `npm run rebuild`.

> Người dùng cuối chỉ cần file cài trong `dist/` — **không cần** Node/VSCode.

## Cấu trúc

```
src/
├─ main/        # Tiến trình chính Electron + CSDL + IPC
│  ├─ db/       # schema.sql (DDL), schema.ts (Drizzle), seed, kết nối
│  └─ ipc/      # Handler: suppliers, brands, categories, products, customers, dashboard
├─ preload/     # Cầu nối an toàn (contextBridge) → window.api
└─ renderer/    # Giao diện React (components + pages)
```

## Dữ liệu

- Lưu tại `%APPDATA%/quan-ly-mat-kinh/salemanagement.db`.
- Bảng được tạo tự động khi mở app lần đầu (từ `src/main/db/schema.sql`).
- Tài khoản mặc định: `admin / admin`.

## Trạng thái

**Phase 0 — Nền tảng** ✅
- Khung app, giao diện cao cấp (glassmorphism), điều hướng
- CSDL đầy đủ 15 bảng + dữ liệu mẫu (NCC, loại, thương hiệu, tài khoản admin)

**Phase 1 — Danh mục & Kho** ✅
- CRUD: Nhà cung cấp, Thương hiệu, Loại, Sản phẩm (+ biến thể & tồn)
- Nhập kho: phiếu nhập theo NCC → tăng tồn, cập nhật giá vốn, sinh công nợ

**Phase 2 — Bán hàng** ✅
- POS: chọn khách (tìm/tạo mới), thêm gọng + tròng, nhập **số độ** (OD/OS, PD…)
- Giảm giá, phương thức thanh toán, trừ tồn tự động, tích điểm khách
- In hóa đơn (mẫu in riêng), lịch sử đơn

**Phase 3+ — Kế tiếp** ⏳
- Báo cáo chi tiết (doanh thu/lợi nhuận/bán chạy/công nợ), Dashboard nâng cao
- Import dữ liệu từ 4 file Excel hiện có
- Sao lưu/khôi phục, đăng nhập & phân quyền, mã vạch & in tem, đóng gói installer

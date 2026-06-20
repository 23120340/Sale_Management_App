# KẾ HOẠCH PHẦN MỀM QUẢN LÝ BÁN HÀNG — CỬA HÀNG MẮT KÍNH

> Tài liệu kế hoạch (bản v1) — soạn dựa trên khảo sát dữ liệu thực tế trong thư mục `SaleManagementApp/docs`.
> Mục tiêu: giúp bạn quyết định **làm App hay làm Web**, và có một lộ trình rõ ràng để xây dựng phần mềm.

---

## Mục lục

1. [Tổng quan & mục tiêu](#1-tổng-quan--mục-tiêu)
2. [Hiểu nghiệp vụ từ dữ liệu hiện có](#2-hiểu-nghiệp-vụ-từ-dữ-liệu-hiện-có)
3. [Phạm vi tính năng (Module)](#3-phạm-vi-tính-năng-module)
4. [Mô hình dữ liệu](#4-mô-hình-dữ-liệu)
5. [Hai phương án triển khai: App vs Web](#5-hai-phương-án-triển-khai-app-vs-web)
6. [Khuyến nghị chọn phương án](#6-khuyến-nghị-chọn-phương-án)
7. [Kiến trúc & công nghệ đề xuất](#7-kiến-trúc--công-nghệ-đề-xuất)
8. [Thiết kế UI/UX](#8-thiết-kế-uiux)
9. [Lộ trình triển khai theo phase](#9-lộ-trình-triển-khai-theo-phase)
10. [Chuyển dữ liệu từ Excel + Sao lưu + Cập nhật](#10-chuyển-dữ-liệu-từ-excel--sao-lưu--cập-nhật)
11. [Chi phí dự kiến](#11-chi-phí-dự-kiến)
12. [Rủi ro & giảm thiểu](#12-rủi-ro--giảm-thiểu)
13. [Bước tiếp theo (cần bạn quyết định)](#13-bước-tiếp-theo-cần-bạn-quyết-định)

---

## 1. Tổng quan & mục tiêu

Bạn đang quản lý cửa hàng **mắt kính** bằng nhiều file Excel rời rạc (nhập kho, xuất kho, danh bạ khách hàng, chốt đơn). Cách làm này khó tra cứu, dễ sai số liệu, không biết tồn kho thực tế, không xem được lãi/lỗ và công nợ tức thì.

**Mục tiêu phần mềm:** gom toàn bộ về **một hệ thống duy nhất** để:

- Quản lý **kho** (gọng, tròng, kính mát…) theo nhà cung cấp & thương hiệu, biết **tồn thực tế** mọi lúc.
- **Bán hàng nhanh tại quầy** (chọn gọng + tròng theo độ của khách → in hóa đơn → tự trừ kho).
- Lưu **hồ sơ khách hàng và đơn kính (số độ)** để chăm sóc, nhắc đổi kính.
- Xem **báo cáo doanh thu, lợi nhuận, hàng bán chạy, công nợ nhà cung cấp** chỉ trong vài giây.
- Dễ dùng cho nhân viên không rành máy tính, **cài đặt đơn giản** trên máy tại cửa hàng.

Phần mềm được thiết kế **đủ linh hoạt** để sau này quản lý thêm mặt hàng khác (ví dụ quần áo trẻ em trong file `Chốt sale.xlsx`) mà không phải làm lại.

---

## 2. Hiểu nghiệp vụ từ dữ liệu hiện có

Khảo sát 4 file Excel cho thấy đây là cửa hàng mắt kính nhập hàng từ **nhiều nhà cung cấp**, mỗi nhà cung cấp có nhiều **thương hiệu**.

| File Excel | Vai trò thực tế | Ghi chú |
|---|---|---|
| **Nhập kho gọng đã chỉnh sửa.xlsx** | Sổ kho chính (16 sheet) | Lớn nhất, ~2.860 dòng nhập |
| **DANH BẠ KHÁCH HÀNG MKTQ.xlsx** | Sổ bán hàng theo khách (~2.149 dòng) | Có cột "Số độ khách hàng" = đơn kính |
| **Chốt sale.xlsx** | Chốt đơn **quần áo trẻ em** | Mặt hàng khác mảng kính → xử lý bằng danh mục tổng quát |
| **Sổ làm việc.xlsx** | Trống | Không có dữ liệu |

**Bóc tách các sheet quan trọng trong file kho:**

- `Nhập gọng`, `Xuất gọng`: nhật ký nhập/xuất tổng. Cột: *Công ty cung cấp, Thương hiệu, Chất liệu, Mã, Nam/Nữ, Số lượng, Đơn giá, Thành tiền* (sheet Xuất có thêm *Ngày xuất*).
- Mỗi nhà cung cấp có **một cặp sheet**: `Công ty <X>` (nhập thô) + `Danh sách gọng <X>` (danh mục tồn đã gộp). Ví dụ: *Tuyết Hà, 101, Anh Cường, ONE WAY, AR GROUP, Hào Phát*.
- `Danh sách gọng` (master): ánh xạ **Thương hiệu → Công ty cung cấp** và danh mục **Loại kính**.

**Các khái niệm nghiệp vụ cốt lõi:**

| Khái niệm | Ví dụ trong dữ liệu |
|---|---|
| **Nhà cung cấp** (Công ty cung cấp) | Tuyết Hà, 101, Anh Cường, ONE WAY, AR GROUP, Hào Phát, Chiến Thắng, Việt Á, VILANDIO, Hanadi… |
| **Thương hiệu** | EXFASH, CATINO, OLIVE, VIGCOM, VENUS, SELINA, CHALLIOL, ACCEDE EYEWEAR, ELLE, BOLON, TITAN, PARIM… |
| **Loại / chất liệu** | Gọng nhựa, Gọng kim loại, Gọng nhựa + kim loại, Gọng nhựa trẻ em, Gọng ốc, Kính mát, Kính mát trẻ em, Kính bơi/bảo hộ trẻ em |
| **Tròng kính (lens)** bán kèm độ | ASX156 / ASX160 / ASX167 (chiết suất 1.56/1.60/1.67), ĐM = đa tròng, ĐT = đổi màu |
| **Mã sản phẩm (SKU)** | Lúc là số (2030, 58082), lúc chữ-số có hậu tố màu/size (`A2009_49_B2`, `VG1502_TRUNGGIA1`) |
| **Giá** | "Giá nhập" (giá vốn) và "Đơn giá"/"Giá bán" (giá bán) |
| **Khách hàng & số độ** | Tên, SĐT, đơn kính dạng tự do: "CẬN 3 CHO 2 MẮT", "MẮT -3 VÀ -2", "125/ADD 175", "0.75 1 CẶP" |

**Quan sát quan trọng về chất lượng dữ liệu (phải xử lý khi chuyển vào phần mềm):**

1. **Ngày tháng** nhiều chỗ sai/placeholder (xuất hiện 31/12/2026, 01/01/2026…).
2. **SĐT** lúc lưu dạng chữ (giữ số 0 đầu), lúc dạng số; có dòng để trống.
3. Cột **"Công ty"** trong sổ bán hàng thực ra là **nhà cung cấp tròng/gọng**, không phải công ty của khách; có khi ghi "101" (mã nhà cung cấp).
4. **Cột không đồng nhất** giữa các sheet nhà cung cấp (có sheet có "Giá nhập", sheet khác chỉ có "Giá bán").
5. **"Số độ"** là chữ tự do → cần chuẩn hóa thành cấu trúc mắt phải/mắt trái (Cầu/Loạn/Trục/ADD/PD).
6. **Mã có hậu tố** màu/size → cần tách "sản phẩm gốc" và "biến thể".
7. **Trộn hai mảng hàng** (kính + quần áo trẻ em) → cần mô hình danh mục tổng quát.

---

## 3. Phạm vi tính năng (Module)

Phân theo 3 nhóm ưu tiên: **MVP** (bắt buộc, làm trước), **Nên có**, **Nâng cao**.

| Module | Mô tả | Nhóm |
|---|---|---|
| **Danh mục: Nhà cung cấp** | Thêm/sửa/xóa NCC, thông tin liên hệ | MVP |
| **Danh mục: Thương hiệu** | Mỗi thương hiệu thuộc 1 NCC | MVP |
| **Danh mục: Loại/Chất liệu** | Gọng nhựa/kim loại/ốc, kính mát, tròng, hàng khác | MVP |
| **Sản phẩm & biến thể** | Mã (SKU), tên, thương hiệu, loại, giới tính, **giá nhập / giá bán**, ảnh; biến thể màu–size | MVP |
| **Nhập kho** | Phiếu nhập theo NCC → tăng tồn, ghi giá vốn, sinh công nợ | MVP |
| **Bán hàng / POS** | Tạo đơn gồm **gọng + tròng + số độ của khách**, giảm giá, thu tiền, **in hóa đơn/phiếu**, tự trừ kho | MVP |
| **Tồn kho** | Xem tồn realtime, **cảnh báo sắp hết**, lịch sử nhập–xuất theo sản phẩm | MVP |
| **Khách hàng & Đơn kính** | Hồ sơ khách + **lịch sử số độ** (đo mắt), tìm theo SĐT/tên | MVP |
| **Báo cáo cơ bản** | Doanh thu theo ngày/tháng, **lợi nhuận gộp** (giá bán − giá nhập), top bán chạy | MVP |
| **Người dùng & phân quyền** | Chủ / Quản lý / Nhân viên; đăng nhập | MVP |
| **Sao lưu / khôi phục** | Sao lưu CSDL 1 chạm + tự động | MVP |
| **Import từ Excel** | Nạp dữ liệu cũ từ 4 file hiện tại | MVP |
| **Dashboard tổng quan** | Thẻ số liệu nhanh + biểu đồ doanh thu | Nên có |
| **Công nợ nhà cung cấp** | Phải trả / đã trả / còn lại theo phiếu nhập | Nên có |
| **Kiểm kho & điều chỉnh** | Đếm thực tế, lập biên bản lệch | Nên có |
| **Quét/Nhập mã vạch & in tem giá** | Bán/nhập nhanh bằng máy quét; in tem barcode | Nên có |
| **Xuất Excel/PDF** | Mọi danh sách/báo cáo xuất ra file | Nên có |
| **Nhắc tái khám / đổi kính** | Nhắc khách theo chu kỳ đơn kính | Nên có |
| **Nhật ký thao tác (audit log)** | Ai sửa gì, lúc nào | Nên có |
| **Khách thân thiết / tích điểm** | Tích lũy, hạng khách, ưu đãi | Nâng cao |
| **Bảo hành gọng / đổi–trả** | Theo dõi phiếu bảo hành, đổi trả | Nâng cao |
| **Sổ quỹ thu–chi** | Quản lý tiền mặt cuối ngày | Nâng cao |
| **Đa chi nhánh / đồng bộ cloud** | Nhiều cửa hàng dùng chung dữ liệu | Nâng cao |
| **Quản lý mặt hàng khác** | Quần áo trẻ em… qua danh mục tổng quát | Nâng cao |

---

## 4. Mô hình dữ liệu

### 4.1. Các thực thể chính

```
NhaCungCap (id, ten, sdt, dia_chi, ghi_chu)
ThuongHieu (id, ten, nha_cung_cap_id→NhaCungCap)
DanhMuc    (id, ten, nhom)          # nhóm: Gọng / Tròng / Kính mát / Phụ kiện / Hàng khác
SanPham    (id, ma_sku, ten, thuong_hieu_id→ThuongHieu, danh_muc_id→DanhMuc,
            chat_lieu, gioi_tinh[Nam/Nữ/Unisex], gia_nhap, gia_ban, anh, mo_ta, trang_thai)
BienThe    (id, san_pham_id→SanPham, mau, size, ma_sku_bien_the, gia_ban_rieng?)  # vd hậu tố _49_B2
TonKho     (bien_the_id→BienThe, so_luong_ton, ton_toi_thieu, vi_tri)

PhieuNhap     (id, ngay, nha_cung_cap_id→NhaCungCap, nguoi_nhap_id→NguoiDung, tong_tien, ghi_chu)
ChiTietNhap   (id, phieu_nhap_id→PhieuNhap, bien_the_id→BienThe, so_luong, gia_nhap, thanh_tien)

KhachHang     (id, ten, sdt, dia_chi, ngay_sinh, diem_tich_luy, ghi_chu)
DonKinh       (id, khach_hang_id→KhachHang, ngay_do, nguoi_do,
               # Mắt phải (OD): sph_od, cyl_od, axis_od, add_od
               # Mắt trái (OS): sph_os, cyl_os, axis_os, add_os
               pd, loai_trong, ghi_chu, hoa_don_id?→HoaDon)

HoaDon        (id, ma_hd, ngay, khach_hang_id→KhachHang, nguoi_ban_id→NguoiDung,
               tong_tien, giam_gia, thanh_tien, da_thanh_toan, phuong_thuc, trang_thai)
ChiTietBan    (id, hoa_don_id→HoaDon, bien_the_id→BienThe, loai_dong[Gọng/Tròng/Khác],
               so_luong, don_gia, thanh_tien, don_kinh_id?→DonKinh)

NguoiDung     (id, ten_dang_nhap, mat_khau_hash, ho_ten, vai_tro[Chủ/Quản lý/Nhân viên], trang_thai)
CongNoNCC     (id, phieu_nhap_id→PhieuNhap, phai_tra, da_tra, con_lai, cap_nhat_luc)
NhatKy        (id, nguoi_dung_id→NguoiDung, hanh_dong, doi_tuong, thoi_gian, chi_tiet)
```

### 4.2. Quan hệ (ERD dạng text)

- `NhaCungCap` **1–n** `ThuongHieu` **1–n** `SanPham` **1–n** `BienThe` **1–1** `TonKho`.
- `SanPham` **n–1** `DanhMuc`.
- `PhieuNhap` **1–n** `ChiTietNhap` **n–1** `BienThe`; `PhieuNhap` **1–1** `CongNoNCC`.
- `HoaDon` **1–n** `ChiTietBan` **n–1** `BienThe`; `HoaDon` **n–1** `KhachHang`.
- `KhachHang` **1–n** `DonKinh`; mỗi dòng tròng trong `ChiTietBan` có thể trỏ tới 1 `DonKinh`.
- `NguoiDung` **1–n** `HoaDon`, `PhieuNhap`, `NhatKy`.
- **Tồn kho hiện tại** = Σ nhập − Σ bán − điều chỉnh (tính theo `BienThe`).

### 4.3. Ánh xạ Excel → CSDL (rút gọn)

| Cột Excel | Vào bảng/trường | Xử lý |
|---|---|---|
| Công ty cung cấp / Công ty | `NhaCungCap.ten` | "101" giữ nguyên làm tên NCC |
| Thương hiệu | `ThuongHieu.ten` (+ liên kết NCC từ sheet "Danh sách gọng") | |
| Chất liệu / Loại kính | `DanhMuc.ten` | gom về danh mục chuẩn |
| Mã | `SanPham.ma_sku` / `BienThe.ma_sku_bien_the` | tách hậu tố `_màu_size` → biến thể |
| Tên sản phẩm | `SanPham.ten` | nếu trống thì ghép "Loại + Thương hiệu + Mã" |
| Nam/Nữ | `SanPham.gioi_tinh` | trống → Unisex |
| Số lượng | `ChiTietNhap.so_luong` / `TonKho` | |
| Giá nhập | `SanPham.gia_nhap`, `ChiTietNhap.gia_nhap` | |
| Đơn giá / Giá bán | `SanPham.gia_ban` | thống nhất 1 trường |
| Ngày (sổ bán) | `HoaDon.ngay` | sửa ngày sai/placeholder |
| Tên khách hàng, SĐT | `KhachHang.ten`, `KhachHang.sdt` | chuẩn hóa SĐT về chuỗi |
| Số Độ Khách Hàng | `DonKinh.*` | tách OD/OS/ADD/PD từ chữ tự do |
| Thành tiền | `ChiTietBan.thanh_tien` / `HoaDon.thanh_tien` | |

### 4.4. Quy tắc chuẩn hóa khi import

- **Ngày**: ngày tương lai vô lý / trống → đánh dấu "cần kiểm tra", không tự bịa.
- **SĐT**: ép về chuỗi, thêm số 0 đầu nếu thiếu; loại ký tự thừa.
- **"Số độ"**: dùng bộ phân tích (parser) tách "CẬN 3", "-3", "125/ADD 175" → cầu (Sph), loạn (Cyl), ADD…; phần không tách được giữ ở `ghi_chu`.
- **Mã trùng + hậu tố**: gộp về 1 `SanPham`, mỗi hậu tố là 1 `BienThe`.
- **Gộp tồn**: tồn đầu kỳ = bảng "Danh sách gọng <X>"; sau đó tồn = nhập − xuất.
- Mọi dòng lỗi đưa vào **"hàng chờ duyệt"** để bạn xem lại, không nạp mù.

---

## 5. Hai phương án triển khai: App vs Web

### 5.1. Phương án A — Ứng dụng Desktop (cài trên máy)

**Trả lời thẳng câu hỏi của bạn:** ✅ **CÓ**, hoàn toàn cài được lên máy người khác mà **KHÔNG cần họ tải VSCode hay cài môi trường lập trình**.

Cơ chế: trên máy lập trình, ta **đóng gói (build)** dự án thành **một bộ cài đặt** — file `.exe` hoặc `.msi`. Người dùng chỉ việc **double-click → Next → Finish** giống cài Zalo/Word, hoặc dùng **bản portable** (chạy trực tiếp không cần cài). VSCode/Node… chỉ cần ở máy **người lập trình**, không liên quan máy khách.

**Các công nghệ đóng gói:**

| Công nghệ | Đầu ra | Dung lượng | Yêu cầu máy đích | Ghi chú |
|---|---|---|---|---|
| **Electron + electron-builder** | `.exe` (NSIS) / portable | ~80–150 MB | Windows 10/11 | Dễ nhất, nhiều tài liệu, **tự cập nhật** (electron-updater), dùng thẳng React+Tailwind |
| **Tauri** | `.msi` / `.exe` | **~5–15 MB** | WebView2 (đã có sẵn trên Win 10/11) | Rất nhẹ, ít tốn RAM (hợp máy cấu hình yếu), React+Tailwind frontend |
| **.NET (WPF/WinForms)** | `.exe` self-contained / MSIX | ~60–150 MB | Windows | Native, ổn định, nhưng **khó đạt phong cách glassmorphism React** như yêu cầu thiết kế |

- **CSDL:** **SQLite** — một file `.db` nằm trên máy, chạy **offline**, nhanh, không cần server.
- **Sao lưu:** copy file `.db` hoặc tự động sao lưu định kỳ ra thư mục/USB/Google Drive.
- **Cập nhật:** tích hợp **auto-update** (app tự tải bản mới) — chỉ cần một nơi đặt file cập nhật (GitHub Releases / một link).
- **Nhiều máy trong cửa hàng (LAN):** đặt CSDL dùng chung trên 1 máy "chủ" + chạy một dịch vụ nhẹ trong mạng nội bộ; hoặc nâng lên cloud (xem Nâng cao).

### 5.2. Phương án B — Ứng dụng Web

Phần mềm chạy trên **trình duyệt**. "Cài lên máy khác" = chỉ cần **mở một đường link (URL)**; hoặc làm **PWA** để cài như app và chạy offline.

- Hai cách đặt: **trên cloud** (truy cập mọi nơi) hoặc **tự host trong mạng cửa hàng** (LAN).
- **Stack:** React + Tailwind (frontend) + backend (Node/Express hoặc Next.js, hoặc FastAPI) + CSDL **PostgreSQL/MySQL** (hoặc Supabase).
- **Chi phí:** cần **hosting** (gói rẻ vài USD/tháng, hoặc free tier có giới hạn) + **tên miền** (~200–300k/năm, không bắt buộc).
- Ưu: đa máy/đa chi nhánh, dữ liệu tập trung, cập nhật một lần áp dụng cho tất cả.
- Nhược: **phụ thuộc Internet** (trừ khi tự host LAN), dữ liệu nằm trên cloud, nhiều thành phần phải vận hành/bảo trì hơn.

### 5.3. Bảng so sánh tổng hợp

| Tiêu chí | Desktop App | Web App |
|---|---|---|
| Chi phí ban đầu | Thấp (không cần server) | Trung bình |
| Chi phí vận hành | ~0đ | Hosting + tên miền hằng tháng/năm |
| Hoạt động offline | ✅ Rất tốt | ⚠️ Chỉ khi tự host LAN hoặc PWA |
| Đa máy / đa chi nhánh | ⚠️ Cần thiết lập thêm | ✅ Mặc định tốt |
| Tốc độ tại quầy | ✅ Nhanh (chạy ngay trên máy) | Phụ thuộc mạng |
| Bảo mật / riêng tư dữ liệu | ✅ Nằm tại cửa hàng | ⚠️ Trên cloud |
| Dễ triển khai cho người không rành IT | ✅ Cài 1 lần | ✅ Mở link (nhưng cần internet) |
| Cập nhật phần mềm | Auto-update | ✅ Triển khai 1 lần |
| Sao lưu | Tự lo (copy .db / auto) | ✅ Nhà cung cấp cloud lo |
| Khả năng mở rộng | Trung bình | ✅ Cao |

---

## 6. Khuyến nghị chọn phương án

> **Khuyến nghị: Làm ỨNG DỤNG DESKTOP "local-first" trước (Electron hoặc Tauri + React + SQLite), và dùng chung phần giao diện React để sau này dễ đưa lên Web.**

**Lý do:**

1. Bạn có **1 cửa hàng**, bán **tại quầy** → cần **nhanh & chạy được kể cả mất mạng**. Desktop + SQLite đáp ứng tốt nhất.
2. **Không tốn phí hằng tháng** (không cần hosting).
3. **Cài đơn giản** cho máy nhân viên (1 file cài), đúng mong muốn của bạn.
4. **Dữ liệu nằm tại cửa hàng**, riêng tư.
5. Vì giao diện viết bằng **React + Tailwind**, nếu sau này muốn lên **web/đa chi nhánh** thì **tái sử dụng ~80% giao diện**, chỉ cần thêm backend + đổi CSDL → **không phải làm lại từ đầu**.

**Hướng đi lai (khuyến nghị thực tế):** Desktop offline + **tùy chọn sao lưu/đồng bộ lên cloud** (Google Drive hoặc một dịch vụ đồng bộ nhẹ). Vừa an toàn dữ liệu, vừa mở đường cho đa chi nhánh sau này.

Chọn **Electron** nếu ưu tiên dễ làm/nhiều tài liệu; chọn **Tauri** nếu ưu tiên nhẹ & máy cấu hình yếu. Cả hai đều ra được bộ cài Windows.

---

## 7. Kiến trúc & công nghệ đề xuất

### 7.1. Stack khuyến nghị #1 (Desktop)

| Thành phần | Lựa chọn | Lý do |
|---|---|---|
| Khung desktop | **Electron** (hoặc **Tauri**) | Đóng gói ra `.exe`, auto-update |
| Giao diện | **React + TypeScript + Tailwind CSS** | Đúng yêu cầu thiết kế, tái dùng cho web |
| CSDL | **SQLite** (`better-sqlite3`) + **Drizzle ORM** | Nhẹ, nhanh, offline, không cần server |
| Bảng dữ liệu | **TanStack Table** | Lọc/sắp xếp/phân trang mạnh |
| Biểu đồ | **Recharts** | Dashboard doanh thu/tồn kho |
| Form | **React Hook Form + Zod** | Nhập liệu nhanh, validate chặt |
| Xuất Excel | **SheetJS (xlsx)** | Import/export Excel |
| In hóa đơn/PDF | **react-to-print** / template HTML | In phiếu, hóa đơn |
| Mã vạch | **bwip-js** (in tem) + máy quét USB | Bán/nhập nhanh |
| Font | **Vina Sans** (heading) + **Montserrat** (body) — nhúng offline | Đúng yêu cầu, hỗ trợ tiếng Việt |

**Phương án dự phòng #2:** Tauri thay Electron (nhẹ hơn nhiều); hoặc nếu cần web ngay → **Next.js + PostgreSQL/Supabase**.

### 7.2. Sơ đồ kiến trúc (3 tầng)

```
┌────────────────────────────────────────────┐
│  TẦNG GIAO DIỆN (React + Tailwind)          │  Màn hình, component tái sử dụng
├────────────────────────────────────────────┤
│  TẦNG NGHIỆP VỤ (services/use-cases)        │  Bán hàng, nhập kho, tính tồn, báo cáo
├────────────────────────────────────────────┤
│  TẦNG DỮ LIỆU (repository + ORM)            │  Truy vấn, giao dịch
├────────────────────────────────────────────┤
│  SQLite (file .db) trên máy                  │
└────────────────────────────────────────────┘
```

**Luồng "tạo đơn bán":** chọn khách → chọn gọng + tròng → nhập số độ → áp giảm giá → lưu (1 giao dịch: tạo `HoaDon` + `ChiTietBan` + `DonKinh`, **trừ `TonKho`**, ghi `NhatKy`) → in hóa đơn.

### 7.3. Cấu trúc thư mục mẫu

```
sale-management/
├─ electron/                 # tiến trình chính, cửa sổ, auto-update
├─ src/
│  ├─ main.tsx
│  ├─ app/                   # router, layout, theme
│  ├─ components/            # UI tái sử dụng
│  │  ├─ Navbar.tsx  Sidebar.tsx  DataTable.tsx
│  │  ├─ Card.tsx  FormModal.tsx  StatCard.tsx  Toast.tsx
│  ├─ features/
│  │  ├─ dashboard/  sales/  inventory/  stock-in/
│  │  ├─ customers/  prescriptions/  suppliers/  reports/  settings/
│  ├─ db/                    # schema (Drizzle), migrations, seed
│  ├─ services/              # nghiệp vụ: salesService, inventoryService...
│  ├─ lib/                   # tiện ích: parsePrescription, money, date
│  └─ assets/fonts/          # Vina Sans, Montserrat (offline)
├─ scripts/import-excel/     # script nạp dữ liệu từ 4 file Excel
└─ package.json
```

---

## 8. Thiết kế UI/UX

Áp dụng tinh thần thiết kế cao cấp trong yêu cầu (glassmorphism, font **Vina Sans** cho tiêu đề + **Montserrat** cho nội dung, animation mượt, icon monochrome), nhưng **điều chỉnh cho phần mềm nghiệp vụ**: ưu tiên bảng dữ liệu rõ ràng, form nhập nhanh, thao tác ít bước.

- **Bố cục:** **Sidebar trái** (điều hướng) + **thanh trên** (tìm kiếm, người dùng) + vùng nội dung. *(Không dùng kiểu landing-page cuộn dọc; đó là phong cách cho trang giới thiệu, không hợp app nhập liệu.)*
- **Glassmorphism** dùng có chừng mực ở: thẻ thống kê dashboard, modal, thanh điều hướng — giữ nền sáng, dễ đọc, tương phản tốt khi nhập liệu nhiều.
- **Chế độ Sáng/Tối**, hỗ trợ **Unicode tiếng Việt** đầy đủ.
- **Phím tắt** cho bán hàng nhanh (F-keys), hỗ trợ máy quét mã vạch.

**Các màn hình chính:**

1. **Đăng nhập** (theo vai trò).
2. **Dashboard** — thẻ số liệu (doanh thu hôm nay, đơn, tồn cảnh báo, công nợ) + biểu đồ.
3. **Bán hàng (POS)** — chọn khách, gọng + tròng + số độ, giảm giá, thu tiền, in hóa đơn.
4. **Sản phẩm & Tồn kho** — danh sách, lọc theo NCC/thương hiệu/loại, cảnh báo hết hàng.
5. **Nhập kho** — tạo phiếu nhập theo NCC, cập nhật tồn & công nợ.
6. **Khách hàng & Đơn kính** — hồ sơ, lịch sử số độ, nhắc đổi kính.
7. **Nhà cung cấp & Công nợ** — danh sách NCC, phải trả/đã trả.
8. **Báo cáo** — doanh thu, lợi nhuận, bán chạy, tồn theo NCC.
9. **Cài đặt** — người dùng/phân quyền, sao lưu, import Excel, thông tin cửa hàng (in hóa đơn).

---

## 9. Lộ trình triển khai theo phase

| Phase | Nội dung | Kết quả | Thời lượng tương đối |
|---|---|---|---|
| **0. Khởi tạo** | Dựng dự án Electron+React+Tailwind+SQLite, theme, font, layout, đăng nhập | App chạy được khung sườn | ~1 tuần |
| **1. Danh mục + Kho** | NCC, thương hiệu, loại, sản phẩm + biến thể, **nhập kho**, tồn | Quản lý được hàng hóa & tồn | ~2 tuần |
| **2. Bán hàng (MVP)** | POS: gọng+tròng+số độ, in hóa đơn, trừ kho, khách hàng | **Bán hàng thực tế được** | ~2 tuần |
| **3. Import dữ liệu cũ** | Script nạp 4 file Excel, làm sạch, đối soát | Dữ liệu cũ vào hệ thống | ~1 tuần |
| **4. Báo cáo + Dashboard** | Doanh thu, lợi nhuận, bán chạy, công nợ NCC | Xem số liệu kinh doanh | ~1–2 tuần |
| **5. Hoàn thiện** | Sao lưu/khôi phục, mã vạch/in tem, phân quyền, nhật ký, **đóng gói installer + auto-update** | **Bản cài giao cho cửa hàng** | ~2 tuần |
| **6. Nâng cao (tùy chọn)** | Tích điểm, bảo hành, đồng bộ cloud, đa chi nhánh | Mở rộng dần | sau |

> Ước lượng tổng MVP dùng được: **~6–8 tuần** (1 lập trình viên, làm tập trung). Đây là ước lượng tương đối, phụ thuộc thời gian thực tế và mức độ làm sạch dữ liệu cũ.

---

## 10. Chuyển dữ liệu từ Excel + Sao lưu + Cập nhật

**Chuyển dữ liệu (migrate):**

1. Viết script đọc 4 file Excel → đẩy vào CSDL theo bảng ánh xạ (mục 4.3).
2. Áp **quy tắc làm sạch** (mục 4.4): ngày, SĐT, "số độ", mã + biến thể, cột không đồng nhất.
3. Dòng lỗi → đưa vào **"hàng chờ duyệt"** để bạn kiểm tra trước khi chấp nhận.
4. **Đối soát**: so tổng số lượng/tổng tiền giữa Excel và phần mềm để chắc không lệch.

**Sao lưu:** tự động sao lưu file `.db` theo lịch (hằng ngày) + nút "Sao lưu ngay" ra USB/thư mục/Google Drive; giữ N bản gần nhất; có chức năng **khôi phục**.

**Cập nhật phần mềm:** tích hợp **auto-update** — phát hành bản mới ở một nơi (vd GitHub Releases), app tự kiểm tra & cập nhật. Không phải đi cài lại từng máy.

**Bảo trì:** mỗi bản phát hành kèm ghi chú thay đổi; định kỳ kiểm tra dung lượng/sao lưu.

---

## 11. Chi phí dự kiến

| Khoản | Desktop App | Web App |
|---|---|---|
| Phát triển (1 lần) | Tương đương | Tương đương (thêm phần backend) |
| Hosting/Server | **0đ** | ~vài USD/tháng (hoặc free tier giới hạn) |
| Tên miền | Không cần | ~200–300k/năm (không bắt buộc) |
| CSDL | SQLite (miễn phí) | PostgreSQL/Supabase (free tier hoặc trả phí) |
| Vận hành hằng tháng | **Gần như 0đ** | Có chi phí định kỳ |
| Phụ kiện gợi ý | Máy in hóa đơn, máy quét mã vạch (tùy chọn) | Tương tự |

→ **Desktop tiết kiệm chi phí vận hành nhất** cho 1 cửa hàng.

---

## 12. Rủi ro & giảm thiểu

| Rủi ro | Giảm thiểu |
|---|---|
| Dữ liệu cũ bẩn/không nhất quán | "Hàng chờ duyệt" + đối soát trước khi nạp; không tự bịa số liệu |
| Mất dữ liệu (hỏng máy) | Sao lưu tự động + bản ra USB/cloud + chức năng khôi phục |
| "Số độ" tự do khó tách | Parser bán tự động + cho sửa tay; phần chưa tách giữ ở ghi chú |
| Nhân viên không quen máy tính | UI đơn giản, phím tắt, hỗ trợ máy quét; tài liệu hướng dẫn ngắn |
| Cần dùng nhiều máy/đa chi nhánh sau này | Đã thiết kế tái dùng React → nâng lên web/cloud không làm lại |
| Phụ thuộc 1 lập trình viên | Code có cấu trúc rõ, tài liệu; CSDL chuẩn dễ bàn giao |

---

## 13. Bước tiếp theo (cần bạn quyết định)

1. **Chốt phương án:** Desktop (khuyến nghị) hay Web? → tôi đề xuất **Desktop local-first**.
2. **Chốt khung desktop:** **Electron** (dễ) hay **Tauri** (nhẹ)?
3. **Xác nhận phạm vi MVP** (mục 3): có bỏ/thêm module nào không?
4. **Xác nhận quy tắc "số độ"** và cách bạn ghi đơn kính thực tế (để làm parser đúng).
5. **Thông tin in hóa đơn:** tên cửa hàng, logo, địa chỉ, SĐT.
6. Sau khi chốt, tôi sẽ **khởi tạo dự án (Phase 0)** và làm trước **module Kho + Nhập kho** để bạn dùng thử.

> Bạn muốn tôi bắt đầu dựng khung dự án (Phase 0) theo phương án Desktop + Electron + React + SQLite luôn không? Hay điều chỉnh gì trong kế hoạch này trước?

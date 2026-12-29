# Quản lý Mắt Kính — Ứng dụng Desktop

Phần mềm quản lý bán hàng cho cửa hàng mắt kính. Chạy **offline** trên máy tính Windows,
đóng gói thành **bộ cài đặt `.exe`** để cài cho máy khác mà không cần cài môi trường lập trình.

## Bản hiện tại 2.6.0 — bản sao ngoài máy, đặt cọc, mã PIN, nhắc khách (29/12/2026)

- **Bản sao ngoài máy:** Cài đặt → "Bản sao ngoài máy" → Chọn USB, hoặc thư mục Google Drive/OneDrive trên máy. Mỗi ngày app chép thêm một bản vào thư mục con `Sao luu Mat Kinh - <tên máy>`, kiểm lại nội dung sau khi chép, giữ 30 bản gần nhất. Quá 3 ngày chưa chép được thì mọi trang đều báo.
- **Đặt cọc:** lúc bán chọn "Đặt cọc" rồi nhập tiền khách đưa; phải có tên khách. Hóa đơn in thêm "Đã trả" và "Còn thiếu". Khách hàng → "Đơn kính chưa giao" có số còn thiếu, thu nốt lúc giao hoặc sau. Hai máy cùng thu một khoản thì máy sau bị từ chối.
- **Mã PIN chủ tiệm:** Cài đặt → "Mã PIN chủ tiệm", 4–6 số, đặt trên máy giữ dữ liệu, không đặt thì app chạy như cũ. Hỏi khi xóa hóa đơn, xem Báo cáo, xóa hoặc phục hồi dữ liệu; nhập đúng thì mở 10 phút. Sai 5 lần phải chờ một phút.
- **Quên mã PIN:** Cài đặt → "Mở thư mục dữ liệu" trên máy giữ dữ liệu, tạo tệp trống tên `quen-pin.txt`, rồi mở lại trang. App bỏ mã, xóa tệp đó và ghi vào Lịch sử. Mã này ngăn bấm nhầm và người tò mò, không thay cho mật khẩu Windows.
- **Nhắc khách:** Khách hàng → "Nhắc khách" liệt kê khách có số điện thoại, đã từng đo mắt và chưa quay lại hơn 6 tháng, 1 năm hoặc 2 năm. Bấm "Đã gọi" thì 3 tháng sau mới hiện lại.
- **Giới hạn:** Báo cáo tính trọn giá trị đơn vào ngày bán, kể cả đơn mới cọc. Trang Tổng quan vẫn hiện doanh thu khi chưa nhập PIN.
- **Nâng cấp:** mở thẳng dữ liệu 2.4.2 và 2.5.0, cần quay lại vẫn được. Nhiều máy thì cập nhật Máy chủ trước; máy khách bản cũ không hỏi được mã PIN, nên cập nhật hết các máy trước khi đặt mã.

Đạt 13 bộ regression, 68 kiểm tra giao diện và 40 kiểm tra camera trên bản đã đóng gói. Chưa thử với USB thật, iPhone thật, hai máy thật trong mạng và máy in thật.
Bộ cài mới nhất: `dist/release-2.6.0/QuanLyMatKinh-Setup-2.6.0.exe`.

## Bản 2.5.0 — in đủ hóa đơn, giữ được dữ liệu, nhanh hơn (27/12/2026)

- **In hóa đơn:** giấy in có đủ món, số độ, giảm giá và tổng tiền trên khổ A4, A5 và giấy cuộn 80 mm; hóa đơn dài tự sang trang. Bản 2.4.2 in thiếu: giấy chỉ có tên cửa hàng và khách.
- **Cứu dữ liệu:** tệp dữ liệu mất hoặc hỏng thì app hỏi ngay lúc mở và phục hồi từ bản sao lưu gần nhất, tệp cũ vẫn được giữ lại. Nút Phục hồi trong Cài đặt dùng được cả khi dữ liệu hỏng một phần.
- **Sao lưu tự động:** chạy nền mỗi ngày kể cả khi app mở suốt, không khóa việc bán hàng. Ngày nào chưa sao lưu được thì mọi trang đều báo, kèm nút thử lại.
- **Nhiều máy:** cổng mạng bị chiếm thì app nói rõ lý do, cho thử lại, giữ nguyên thiết lập và mã ghép nối. Máy khách xóa được hóa đơn, ghi được lần khách ghé. Mất kết nối thì trang báo "Chưa tải được dữ liệu" kèm nút Thử lại, đơn đang nhập vẫn còn.
- **Nhanh hơn khi dữ liệu nhiều:** với dữ liệu thử cỡ một năm, trang Khách hàng mở từ 6,0 giây còn 0,02 giây, Báo cáo từ 5,0 giây còn 0,34 giây.
- **Tìm kiếm:** không cần dấu, không cần đúng thứ tự từ, số điện thoại gõ kiểu nào cũng nhận.
- **Lịch sử:** ghi tên hàng, khách, công ty thay cho mã số; hóa đơn đã xóa giữ lại nội dung; giảm tồn tròng bằng tay cũng được ghi.
- **Màn hình:** app mở phóng to sẵn; nút cuối hộp thoại luôn nằm trong màn hình, kể cả 1366×768 với Chữ lớn; thông báo không che nút Lưu, In; câu hỏi trước khi xóa ghi rõ việc sẽ làm; hộp hỏi và hộp chọn tệp luôn nằm trên app, không khuất phía sau; bỏ chữ quá nhỏ; ngày viết ngày/tháng/năm.
- **Xuất Excel:** trang Kiểm tra dữ liệu xuất đủ dòng (trước chỉ 80 dòng mỗi nhóm), tên cột tiếng Việt, cột rộng vừa chữ.
- **Nâng từ 2.4.2:** bản 2.5.0 mở thẳng dữ liệu cũ, giữ nguyên dữ liệu, thiết lập và mã ghép nối; cần quay lại thì 2.4.2 vẫn mở được. Nhiều máy thì cập nhật Máy chủ trước; máy khách 2.4.2 vẫn bán được trong lúc chờ.

Đạt 13 bộ regression, 64 kiểm tra giao diện và 40 kiểm tra camera trên bản đã đóng gói. Chưa thử với iPhone thật, hai máy thật trong mạng và máy in thật.
Bộ cài: `dist/release-2.5.0/QuanLyMatKinh-Setup-2.5.0.exe`.

## Bản 2.4.2 — font tiêu đề và dữ liệu ngày 25–26/10

Khôi phục Vina Sans cho tiêu đề Windows, giữ Montserrat cho nội dung/ô nhập; giữ OCR và lịch sử khám từ 2.4.1.
Database bàn giao riêng đã gộp hai sản phẩm mới, 11 phiếu nhập và 378 chứng từ điều chỉnh tồn, không tăng doanh thu bán.
[Database, báo cáo đối chiếu và giới hạn còn lại](../../Outputs/SaleManagementApp-merge-2026-10-26/BAO-CAO-HOP-NHAT.md).
Bộ cài: `dist/release-2.4.2/QuanLyMatKinh-Setup-2.4.2.exe`. Các bộ cài cũ hơn đã dọn theo yêu cầu; các mục phía dưới là lịch sử thay đổi.

## Bản 2.4.0 — OCR ngay trong luồng quét

Chọn khung video ổn định/rõ hơn trước khi gửi; đọc theo mặt giá/mặt sau, tự chạy OCR đầy đủ khi tem khó.
Giữ JPEG đủ chất lượng để tránh nén lại làm mất nét chữ nhỏ; ghép vùng giá bị tách ô và mã màu xuống dòng.
Vẫn xác nhận nhiều khung độc lập, dọn bộ nhớ từng món và dùng giá bán trong app khi tính tiền.
[Kết quả đo, giới hạn và bộ cài](../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/stream-ocr-2.4.0/README.md).

## Bản 2.3.1 — tem đã bỏ và điều khiển camera

Tem đã bỏ được gom vào một ô thu gọn, chỉ mở chi tiết khi bấm. Camera iPhone tự tạo/hiện QR.
Điện thoại có nút chụp thủ công dự phòng khi quét chậm, dùng lại mặt trước đã đọc; Quét lại và Tem tiếp theo xuất hiện theo từng trạng thái.
[Báo cáo và bộ cài](../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/camera-controls-2.3.1/README.md).

## Bản 2.3.0 — quét tự động và dọn cache từng món

Điện thoại tự đọc mặt giá, báo lật tem, đọc mặt sau rồi tạo một kết quả. Không cần bấm chụp/gửi; món xong dừng để chủ cửa hàng xác nhận và quét món tiếp theo.
Chuẩn hóa chất liệu, nhóm trẻ em, hiệu có hậu tố EYEWEAR và mã khác hoa/thường; gợi ý tốt nhất được ưu tiên.
Khung thử không ghi database; xong món giải phóng ảnh và bằng chứng tạm, đóng worker OCR khi rảnh. Thẻ dùng ảnh nhỏ, ảnh lớn chỉ tải khi xem.
[Hướng dẫn](../docs/features/phone-camera.md) · [Báo cáo/bộ cài](../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/auto-scan-2.3.0/README.md).

## Bản 2.2.4 — ưu tiên kết quả khớp nhất

Xếp gợi ý theo mã nhận diện và số trường khớp đầy đủ; khớp đủ Kim loại + Nhựa đứng trước loại chỉ khớp một chất liệu.
Kết quả tốt nhất duy nhất nằm đầu, có nhãn **Khớp nhất** và khung xanh dương. Thẻ ngoài và các lựa chọn khác dùng viền trung tính.
Thiếu mã/hiệu/chất liệu trong danh mục vẫn được tìm bằng công ty + giá. Kết quả ngang nhau không được phân định bằng tồn kho để gắn nhãn tốt nhất.
[Báo cáo và bộ cài 2.2.4](../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/best-match/README.md).

## Bản 2.2.3 — sửa ảnh đen và đọc tem

Chờ khung hình thực trước khi chụp, bỏ ảnh đen và tự lấy khung video mới khi ảnh tĩnh lỗi.
Đọc riêng vùng giá/chữ, ghép thông tin hai mặt. Tem đọc đủ mã/hiệu/chất liệu nhưng sản phẩm trong kho thiếu các trường đó vẫn được gợi ý theo công ty + giá.
Đạt 10 bộ regression, 55 kiểm tra app và 22 kiểm tra camera trên ASAR đã đóng gói; công ty/giá đúng 8/8 cặp mẫu phát triển.
[Báo cáo và giới hạn](../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/BAO-CAO-SUA-CAMERA-OCR-2.2.3.md).
Bộ cài: `dist/camera-ocr-2.2.3/QuanLyMatKinh-Setup-2.2.3.exe`.

## Bản 2.2.2 — camera điện thoại và Montserrat

Chụp trên điện thoại, xem lại/phóng lớn hai mặt rồi gửi; Windows nhận và hiện Công ty / Hiệu / Chất liệu / Giá / Mã.
Gửi lại cùng lượt ảnh không tạo tem trùng và ảnh cũ không tự đi vào đơn mới. Máy tính xem kết quả, chọn sản phẩm/số lượng và thanh toán.
Windows và trang điện thoại thống nhất Montserrat, màu nền, nút và khối thông tin; font được đóng gói để chạy local.

[Hướng dẫn camera](../docs/features/phone-camera.md),
[báo cáo bàn giao 2.2.2](../../Outputs/SaleManagementApp-camera-2026-10-26/BAO-CAO-HOAN-THIEN-2.2.2.md).
Bộ cài: `dist/camera-2.2.2/QuanLyMatKinh-Setup-2.2.2.exe`.

## Mốc 2.2.1 — thẻ sản phẩm gọn

Thẻ đỏ chỉ hiện lý do ngắn và các sản phẩm gợi ý; chọn đúng thì chuyển xanh và nhập số lượng mặc định 1.
Số lượng từng tem đồng bộ với giỏ và bản nháp, được kiểm tra tồn khi bán; không hiện thông tin công nghệ/cách quét trên thẻ.
[Báo cáo và ảnh giao diện](../../Outputs/SaleManagementApp-ocr-2026-10-25/compact-cards-2.2.1/BAO-CAO-CARD-SAN-PHAM.md).
Chưa phát hành bộ cài 2.2.1 chung trong lúc phần camera đang được tích hợp.

## Bản 2.2.0 — chụp tem local

Đọc tem bằng mã vạch/OCR local, không dùng LLM; nhận một/hai mặt từ Windows hoặc điện thoại cùng LAN.
Lọc theo công ty + giá, thêm mã khi cần; chủ cửa hàng xác nhận rồi đưa hàng lên đầu giỏ.
Viền xanh khi đã xác nhận và dữ liệu còn hợp lệ; viền đỏ kèm lý do cho các trạng thái còn lại.
Ghi doanh thu/trừ tồn và liên kết ảnh vào hóa đơn trong cùng transaction, giữ giá bán app.

[Hướng dẫn và thiết lập chứng chỉ điện thoại](../docs/features/label-capture.md),
[báo cáo kiểm thử và giới hạn](../../Outputs/SaleManagementApp-ocr-2026-10-25/BAO-CAO-TRIEN-KHAI-2.2.0.md).
Bộ cài: `dist/ocr-2.2.0/QuanLyMatKinh-Setup-2.2.0.exe`. Đạt 8 bộ regression và 52 kiểm tra ASAR/Electron.

## Bản 2.1.0 trước đó — 25/10/2026

Đưa hàng mới chọn lên đầu giỏ; lưu/khôi phục nháp bán và nhập kho; chọn đúng người dùng chung SĐT;
nhập tiền có K/nghìn/triệu, cảnh báo thiếu số 0; sửa ô Excel ngay trong preview; đối chiếu sản phẩm
có nguồn, lý do và trước/sau; chữ lớn/bảng thoáng và tiêu đề card phân biệt rõ với ô nhập.
SQLite chặn tồn âm; đơn bán/phiếu nhập có mã yêu cầu chống ghi lặp sau khi mất phản hồi.

DB mới là `Outputs/SaleManagementApp-usability-2026-10-25/sao-luu-2026-10-24.da-sua-v7.db`;
giá vốn VELATURA #826 đã chốt 9.800.000đ. Đạt 7 bộ regression, 43 kiểm tra Electron production,
34 kiểm chứng DB độc lập và 17 kiểm tra migration/IPC. Bộ cài đã xác minh:
`dist/usability-2.1.0/QuanLyMatKinh-Setup-2.1.0.exe`. Chưa cài hoặc phục hồi vào dữ liệu đang chạy.
Chi tiết: [cải thiện thao tác](../docs/features/usability.md).

Kế hoạch tính năng tiếp theo: [OCR + LLM local, ảnh từ Android/iPhone](../docs/plans/ocr-local.md).

## Bản vá 2.0.4 trước đó

Phiếu trả nhà cung cấp có nhãn riêng, được loại khỏi doanh thu và số lượng bán.
Dòng Excel đã được đối chiếu nhận diện là chứng từ cũ; không trừ/cộng tồn hoặc ghi tiền lần nữa.
Giữ riêng bằng chứng nguồn, các dòng trả/đổi khác chưa xác minh sẽ chờ đối chiếu.
Bộ cài: `dist/confirmed-2.0.4/QuanLyMatKinh-Setup-2.0.4.exe`.

Bản này kế thừa 2.0.3:

Thêm **Kiểm hàng** để đếm thực tế/đối chiếu chênh lệch; gõ loại kính gần đúng;
Excel bắt buộc preview, phân biệt dòng cũ/mới, giữ mốc tồn và SKU đã gộp.
Chi tiết: [Kiểm hàng và đối chiếu Excel](../docs/features/import-stockcheck.md).

Bản này kế thừa thao tác của 2.0.2:

Nhấn tên khách/sản phẩm/nhà cung cấp/thương hiệu để sửa; tiêu đề card nhập liệu đưa con trỏ
vào đúng ô. Nhãn “Sửa”, vùng bấm 44 px, focus hộp thoại và bảo vệ nội dung khi bấm ra ngoài.
Chi tiết và các đề xuất tiếp theo: [cải thiện thao tác](../docs/features/usability.md).

Bản này kế thừa các bản vá 2.0.1:

Đã bổ sung xác thực/mã hóa LAN và bảo vệ IPC, transaction/kiểm tra nhập bán tồn,
import chống trùng và bảo vệ lịch sử, sao lưu/phục hồi có rollback, chuẩn hóa `-125 → -1.25`,
đối soát dữ liệu và báo lỗi trên giao diện. Chi tiết: [báo cáo audit](../docs/security/audit.md).

Chạy `npm test` để kiểm tra các luồng bằng dữ liệu thử riêng; `npm run test:smoke` kiểm tra
bundle vừa build với cửa sổ ẩn và userData tạm. LAN yêu cầu máy chủ/máy khách cùng bản mới và mã ghép nối.

## Công nghệ

- **Electron** + **electron-vite** (đóng gói desktop)
- **React + TypeScript + Tailwind CSS** (giao diện, font Vina Sans + Montserrat nhúng offline)
- **SQLite** (`better-sqlite3`) + **Drizzle ORM** (dữ liệu lưu local)
- TanStack Table, Recharts, SheetJS

## Yêu cầu môi trường (máy lập trình)

- Node.js ≥ 22.12 (khuyến nghị Node 24)
- Windows + Visual Studio Build Tools (C++) — để biên dịch `better-sqlite3`

## Lệnh

> ⚠️ Cài đặt 2 bước (vì `better-sqlite3` là native module — chỉ build cho Node của Electron,
> KHÔNG build cho Node hệ thống; tránh lỗi trên Node 24).

```bash
npm install --ignore-scripts   # 1) cài thư viện, BỎ QUA các script build native
npm run setup                  # 2) tải Electron + build better-sqlite3 cho đúng ABI của Electron

npm run dev        # chạy thử ở chế độ phát triển (hot reload)
npm run typecheck  # kiểm tra kiểu TypeScript
npm test           # các bộ regression, không dùng DB khách hàng
npm run build      # biên dịch main/preload/renderer ra thư mục out/
npm run test:smoke   # mở app vừa build bằng cửa sổ ẩn, dữ liệu tạm, bấm thử từng luồng
npm run test:camera  # luồng camera iPhone bằng ảnh thử
npm run build:win  # đóng gói bộ cài .exe vào thư mục dist/
```

Nếu đổi phiên bản Electron, chạy lại: `npm run rebuild`.

> Người dùng cuối chỉ cần file cài trong `dist/` — **không cần** Node/VSCode.

## Cấu trúc

```
src/
├─ main/        # Tiến trình chính Electron
│  ├─ db/       # schema.sql (DDL), schema.ts (Drizzle), seed, kết nối
│  ├─ ipc/      # Handler cho từng màn hình
│  ├─ lib/      # Sao lưu, lịch sử thay đổi, đối soát, nhập Excel
│  ├─ network/  # Máy chủ / máy khách trong mạng nội bộ
│  ├─ scan/     # Đọc tem bằng ảnh
│  └─ camera/   # Camera iPhone
├─ preload/     # Cầu nối an toàn (contextBridge) → window.api
├─ renderer/    # Giao diện React (components + pages)
└─ shared/      # Hàm dùng chung: tiền, điện thoại, độ kính, tìm không dấu
```

## Dữ liệu

- Lưu tại `%APPDATA%/quan-ly-mat-kinh/salemanagement.db`.
- Bản sao lưu tự động nằm ở `%APPDATA%/quan-ly-mat-kinh/backups`, mỗi ngày một bản, giữ 30 bản. Nên chép thêm ra USB hoặc ổ đĩa khác.
- Bảng được tạo tự động khi mở app lần đầu (từ `src/main/db/schema.sql`).
- Quyền truy cập hiện tại dựa vào tài khoản Windows và mã ghép nối LAN. Đăng nhập/phân quyền nhân viên chưa triển khai.

## Trạng thái

**Phase 0 — Nền tảng** ✅
- Khung app, giao diện cao cấp (glassmorphism), điều hướng
- CSDL SQLite + dữ liệu mẫu (NCC, loại, thương hiệu, tài khoản admin)

**Phase 1 — Danh mục & Kho** ✅
- CRUD: Nhà cung cấp, Thương hiệu, Loại, Sản phẩm (+ biến thể & tồn)
- Nhập kho: phiếu nhập theo NCC → tăng tồn, cập nhật giá vốn, sinh công nợ

**Phase 2 — Bán hàng** ✅
- POS: chọn khách (tìm/tạo mới), thêm gọng + tròng, nhập **số độ** (OD/OS, PD…)
- Giảm giá, phương thức thanh toán, trừ tồn tự động, tích điểm khách
- In hóa đơn (mẫu in riêng), lịch sử đơn

**Phase 3 — Báo cáo, Excel, sao lưu, nhiều máy** ✅
- Tổng quan theo khoảng ngày, báo cáo doanh thu và hàng bán chạy
- Nhập Excel có xem trước và đối chiếu, xuất Excel, kiểm hàng, kiểm tra dữ liệu, lịch sử thay đổi
- Sao lưu tự động mỗi ngày, phục hồi có kiểm tra
- Máy chủ và máy khách trong mạng nội bộ, đọc tem bằng ảnh hoặc camera iPhone, bộ cài `.exe`

**Chưa có** ⏳
- Đăng nhập và phân quyền nhân viên
- Báo cáo lợi nhuận, theo dõi trả nợ nhà cung cấp
- Khách trả trước một phần, in tem mã vạch

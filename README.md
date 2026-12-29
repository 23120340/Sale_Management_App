# SaleManagementApp

Ứng dụng Windows quản lý bán hàng mắt kính, tồn kho, khách hàng và đơn kính.

- [Chạy, kiểm thử và đóng gói ứng dụng](app/README.md).
- [Mục lục tài liệu](docs/README.md).
- [Chụp tem một/hai mặt và tìm hàng local](docs/features/label-capture.md).
- [Camera điện thoại và giao diện Montserrat](docs/features/phone-camera.md).
- [Các bản bàn giao hiện có](../Outputs/README-SaleManagementApp.md).

Mã nguồn nằm trong `app/`. Tài liệu nằm trong `docs/`; ảnh mẫu và đáp án kiểm thử trong `docs/ocr/`.
Các bản database, nhật ký sửa và kết quả kiểm thử theo từng đợt nằm ngoài mã nguồn, dưới `../Outputs/SaleManagementApp-*`.
Các bản 2.1.0/DB v7 đã bàn giao là mốc riêng; bản hiện tại **2.6.0** (29/12/2026) có bản sao ngoài máy, đặt cọc, mã PIN và nhắc khách; từ 2.5.0 đã in đủ hóa đơn, phục hồi được khi dữ liệu hỏng và chạy nhanh hơn, xem [thay đổi](app/README.md). Bản 2.4.2 khôi phục font tiêu đề Vina Sans, giữ OCR/lịch sử khám của 2.4.1 và có database bàn giao riêng đã gộp phần mới ngày 25–26/10: [báo cáo, database và bộ cài](../Outputs/SaleManagementApp-merge-2026-10-26/BAO-CAO-HOP-NHAT.md). `app/dist` giữ các bản 2.4.2, 2.5.0 và 2.6.0.

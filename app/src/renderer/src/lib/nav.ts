import {
  LayoutDashboard,
  ShoppingCart,
  Boxes,
  PackagePlus,
  PackageMinus,
  Users,
  Truck,
  BarChart3,
  Settings,
  History,
  ShieldCheck,
  type LucideIcon
} from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  icon: LucideIcon
  desc: string
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Tổng quan', icon: LayoutDashboard, desc: 'Số liệu kinh doanh tức thời' },
  { path: '/sales', label: 'Bán hàng', icon: ShoppingCart, desc: 'Tạo đơn, gọng + tròng + số độ' },
  { path: '/exports', label: 'Xuất kho', icon: PackageMinus, desc: 'Chi tiết gọng/tròng đã bán' },
  { path: '/products', label: 'Sản phẩm & Tồn kho', icon: Boxes, desc: 'Danh mục hàng hóa và tồn kho' },
  { path: '/stock-in', label: 'Nhập kho', icon: PackagePlus, desc: 'Phiếu nhập theo nhà cung cấp' },
  { path: '/customers', label: 'Khách hàng', icon: Users, desc: 'Hồ sơ khách & đơn kính' },
  { path: '/suppliers', label: 'Nhà cung cấp', icon: Truck, desc: 'Nhà cung cấp & thương hiệu' },
  { path: '/reports', label: 'Báo cáo', icon: BarChart3, desc: 'Doanh thu, lợi nhuận, bán chạy' },
  { path: '/data-audit', label: 'Kiểm tra dữ liệu', icon: ShieldCheck, desc: 'Đối soát tồn kho, phiếu nhập, hóa đơn' },
  { path: '/activity', label: 'Lịch sử hoạt động', icon: History, desc: 'Theo dõi thay đổi sản phẩm, tồn kho, hóa đơn' },
  { path: '/settings', label: 'Cài đặt', icon: Settings, desc: 'Hệ thống, sao lưu, người dùng' }
]

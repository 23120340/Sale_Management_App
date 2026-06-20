import { defineConfig } from 'drizzle-kit'

// Cấu hình dùng cho drizzle-kit (sinh migration trong giai đoạn phát triển).
// Runtime của app KHÔNG phụ thuộc file này — app tạo bảng trực tiếp từ src/main/db/schema.sql.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './drizzle'
})

import sharp from 'sharp'

export async function assertVisibleLabelImage(input: Buffer, maxPixels = 20_000_000): Promise<void> {
  const { data } = await sharp(input, { limitInputPixels: maxPixels, failOn: 'warning' }).rotate()
    .resize(64, 64, { fit: 'fill' }).flatten({ background: '#000000' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  let sum = 0, squares = 0
  const values = [...data].sort((a, b) => a - b)
  for (const value of values) { sum += value; squares += value * value }
  const mean = sum / values.length, deviation = Math.sqrt(Math.max(0, squares / values.length - mean * mean))
  if (mean < 12 && deviation < 8 && values[Math.floor(values.length * .99)] < 22) {
    throw Error('Ảnh tối/đen, chưa thấy tem. Đợi camera rõ hoặc thêm ánh sáng rồi chụp lại.')
  }
}

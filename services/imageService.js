const sharp = require('sharp')
const path = require('path')
const fs = require('fs')
const { responseSuccess, responseError } = require('../utils/response')
const { exec } = require('child_process')

// ============ 图片去水印（Inpainting 算法）============
// 服务端比小程序Canvas更强大，支持高精度处理
async function removeImageWatermark(inputPath, maskRegions) {
  try {
    const image = sharp(inputPath)
    const metadata = await image.metadata()
    const { width, height } = metadata

    // 读取原始图片像素
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })

    // 对每个涂抹区域进行 Inpainting
    for (const region of maskRegions) {
      const { x, y, r } = region
      inpaintRegion(data, info.width, info.height, x, y, r)
    }

    // 输出处理结果
    const outputBuffer = await sharp(data, {
      raw: { width: info.width, height: info.height, channels: info.channels }
    })
      .jpeg({ quality: 95 })
      .toBuffer()

    const outputPath = inputPath.replace(/\.[^.]+$/, '_nowm.jpg')
    fs.writeFileSync(outputPath, outputBuffer)
    return { success: true, path: outputPath, url: `/uploads/${path.basename(outputPath)}` }
  } catch (e) {
    return { success: false, error: e.message }
  }
}

// 简单的 Inpainting：用周围像素均值填充
function inpaintRegion(data, width, height, cx, cy, radius) {
  const r = Math.ceil(radius)
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue
      const px = Math.floor(cx + dx)
      const py = Math.floor(cy + dy)
      if (px < 0 || px >= width || py < 0 || py >= height) continue

      const idx = (py * width + px) * 4
      // 采样周围像素
      let sumR = 0, sumG = 0, sumB = 0, count = 0
      const searchR = Math.max(6, Math.floor(radius * 1.5))
      for (let sy = -searchR; sy <= searchR; sy++) {
        for (let sx = -searchR; sx <= searchR; sx++) {
          const nx = px + sx
          const ny = py + sy
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
          if (sx * sx + sy * sy > searchR * searchR) continue
          // 不采样被涂抹的像素
          let isMasked = false
          const dist = Math.sqrt((nx - cx) * (nx - cx) + (ny - cy) * (ny - cy))
          if (dist <= radius) {
            isMasked = true
          }
          if (!isMasked) {
            const nIdx = (ny * width + nx) * 4
            sumR += data[nIdx]
            sumG += data[nIdx + 1]
            sumB += data[nIdx + 2]
            count++
          }
        }
      }
      if (count > 0) {
        data[idx] = Math.round(sumR / count)
        data[idx + 1] = Math.round(sumG / count)
        data[idx + 2] = Math.round(sumB / count)
      }
    }
  }
}

// ============ 画质增强 ============
async function enhanceImage(inputPath, options = {}) {
  try {
    const { scale = 1.5, sharpen = true } = options
    let pipeline = sharp(inputPath)

    // 获取原始尺寸
    const metadata = await pipeline.metadata()
    const newWidth = Math.round(metadata.width * scale)
    const newHeight = Math.round(metadata.height * scale)

    // 放大 + 锐化
    pipeline = pipeline.resize(newWidth, newHeight, { kernel: 'lanczos3' })
    if (sharpen) {
      pipeline = pipeline.sharpen()
    }
    pipeline = pipeline.normalize() // 自动对比度

    const outputBuffer = await pipeline.jpeg({ quality: 95 }).toBuffer()
    const outputPath = inputPath.replace(/\.[^.]+$/, '_enhanced.jpg')
    fs.writeFileSync(outputPath, outputBuffer)
    return { success: true, path: outputPath, url: `/uploads/${path.basename(outputPath)}` }
  } catch (e) {
    return { success: false, error: e.message }
  }
}

// ============ AI 去水印（加权邻域采样，效果更好）============
async function aiRemoveWatermark(inputPath, maskRegions) {
  try {
    const image = sharp(inputPath)
    const metadata = await image.metadata()
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })

    for (const region of maskRegions) {
      const { x, y, r } = region
      aiInpaint(data, info.width, info.height, x, y, r)
    }

    const outputBuffer = await sharp(data, {
      raw: { width: info.width, height: info.height, channels: info.channels }
    })
      .jpeg({ quality: 95 })
      .toBuffer()

    const outputPath = inputPath.replace(/\.[^.]+$/, '_ai_nowm.jpg')
    fs.writeFileSync(outputPath, outputBuffer)
    return { success: true, path: outputPath, url: `/uploads/${path.basename(outputPath)}` }
  } catch (e) {
    return { success: false, error: e.message }
  }
}

// AI Inpainting：加权邻域采样（距离越近权重越高）
function aiInpaint(data, width, height, cx, cy, radius) {
  const r = Math.ceil(radius)
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue
      const px = Math.floor(cx + dx)
      const py = Math.floor(cy + dy)
      if (px < 0 || px >= width || py < 0 || py >= height) continue

      const idx = (py * width + px) * 4
      let sumR = 0, sumG = 0, sumB = 0, weightSum = 0

      const searchR = Math.max(8, Math.floor(radius * 2))
      for (let sy = -searchR; sy <= searchR; sy++) {
        for (let sx = -searchR; sx <= searchR; sx++) {
          const nx = px + sx
          const ny = py + sy
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
          if (sx * sx + sy * sy > searchR * searchR) continue

          // 检查是否为涂抹点
          let isMasked = false
          const dist2 = (nx - cx) * (nx - cx) + (ny - cy) * (ny - cy)
          if (dist2 <= radius * radius) {
            isMasked = true
          }
          if (isMasked) continue

          // 高斯权重（距离越近权重越高）
          const dist = Math.sqrt(sx * sx + sy * sy)
          const weight = Math.exp(-dist * dist / (2 * 4 * 4)) // sigma=4
          const nIdx = (ny * width + nx) * 4
          sumR += data[nIdx] * weight
          sumG += data[nIdx + 1] * weight
          sumB += data[nIdx + 2] * weight
          weightSum += weight
        }
      }

      if (weightSum > 0) {
        data[idx] = Math.round(sumR / weightSum)
        data[idx + 1] = Math.round(sumG / weightSum)
        data[idx + 2] = Math.round(sumB / weightSum)
      }
    }
  }
}

module.exports = {
  removeImageWatermark,
  enhanceImage,
  aiRemoveWatermark
}

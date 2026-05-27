const fetch = globalThis.fetch || require('node-fetch')
const formidable = require('formidable')
const fs = require('fs')
const path = require('path')
const { responseSuccess, responseError } = require('../utils/response')
const config = require('../config')

// ============ OCR 文字提取 ============
async function extractText(imagePath) {
  try {
    // 方案1：oioweb OCR
    const FormData = require('form-data')
    const formData = new FormData()
    formData.append('file', fs.createReadStream(imagePath))

    const res = await fetch(config.ocrApi, {
      method: 'POST',
      body: formData
    })
    const json = await res.json()
    if (json && (json.result || json.data)) {
      const text = json.result || json.data || ''
      return { success: true, text: typeof text === 'string' ? text : JSON.stringify(text) }
    }
  } catch (e) { /* 继续降级 */ }

  try {
    // 方案2：m党和国家 OCR（免费）
    const FormData = require('form-data')
    const formData = new FormData()
    formData.append('image', fs.createReadStream(imagePath))
    formData.append('language', 'zh-Hans')

    const res = await fetch('https://api.m党和国家.com/ocr/v1/general_basic', {
      method: 'POST',
      body: formData
    })
    const json = await res.json()
    if (json && json.words_result) {
      const text = json.words_result.map(item => item.words).join('\n')
      return { success: true, text }
    }
  } catch (e) { /* 继续降级 */ }

  // 方案3：返回提示
  return { success: false, message: 'OCR服务暂时不可用，请稍后再试' }
}

// ============ 音频提取（ffmpeg） ============
function extractAudio(videoPath) {
  return new Promise((resolve) => {
    const outputPath = videoPath.replace(/\.[^.]+$/, '_audio.mp3')
    // 使用系统 ffmpeg
    const cmd = `ffmpeg -i "${videoPath}" -q:a 0 -map a "${outputPath}" -y`
    const child = require('child_process').exec(cmd, { timeout: 30000 })

    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        resolve({ success: true, path: outputPath, url: `/uploads/${path.basename(outputPath)}` })
      } else {
        // ffmpeg 不可用，返回提示
        resolve({ success: false, message: '音频提取需要服务端安装 ffmpeg，当前环境暂不支持' })
      }
    })

    child.on('error', () => {
      resolve({ success: false, message: '音频提取失败，请确认视频格式是否正确' })
    })
  })
}

// ============ 视频深度去水印（服务端 ffmpeg） ============
function removeVideoWatermark(videoPath, watermarkAreas) {
  return new Promise((resolve) => {
    // 使用 ffmpeg delogo 滤镜去除水印
    const outputPath = videoPath.replace(/\.[^.]+$/, '_nowm.mp4')
    // watermarkAreas: [{x, y, w, h}, ...]
    let filter = ''
    if (watermarkAreas && watermarkAreas.length > 0) {
      filter = watermarkAreas.map(a => `delogo=x=${a.x}:y=${a.y}:w=${a.w}:h=${a.h}`).join(',')
    } else {
      // 默认去除底部10%区域（常见水印位置）
      filter = 'delogo=x=0:y=ih-ih/10:w=iw:h=ih/10'
    }

    const cmd = `ffmpeg -i "${videoPath}" -vf "${filter}" -c:a copy "${outputPath}" -y`
    const child = require('child_process').exec(cmd, { timeout: 60000 })

    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        resolve({ success: true, path: outputPath, url: `/uploads/${path.basename(outputPath)}` })
      } else {
        resolve({ success: false, message: '视频处理失败，请稍后再试' })
      }
    })

    child.on('error', () => {
      resolve({ success: false, message: '视频去水印需要服务端安装 ffmpeg' })
    })
  })
}

module.exports = { extractText, extractAudio, removeVideoWatermark }

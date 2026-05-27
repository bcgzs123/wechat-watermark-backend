const express = require('express')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const { removeImageWatermark, enhanceImage, aiRemoveWatermark } = require('../services/imageService')
const { extractText, extractAudio, removeVideoWatermark } = require('../services/mediaService')
const userRoutes = require('./user')
var authMiddleware = userRoutes.authMiddleware
const { responseSuccess, responseError } = require('../utils/response')

const router = express.Router()
// 云端部署时使用持久化磁盘路径
const uploadDir = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'uploads')
  : path.join(__dirname, '..', 'uploads')
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true })

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 50 * 1024 * 1024 }
})

// ============ 图片去水印 ============
router.post('/remove-watermark', authMiddleware, (req, res) => {
  upload.single('image')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    var maskData = req.body.maskData ? JSON.parse(req.body.maskData) : []
    if (!file || maskData.length === 0) {
      return res.json(responseError('请上传图片并涂抹水印区域'))
    }
    removeImageWatermark(file.path, maskData).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: '处理完成', data: { url: result.url, path: result.path } })
      } else {
        res.json(responseError(result.error || '处理失败'))
      }
    })
  })
})

// ============ 画质增强 ============
router.post('/enhance', authMiddleware, (req, res) => {
  upload.single('image')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    if (!file) return res.json(responseError('请上传图片'))
    enhanceImage(file.path, { scale: 1.5, sharpen: true }).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: '增强完成', data: { url: result.url, path: result.path } })
      } else {
        res.json(responseError(result.error || '增强失败'))
      }
    })
  })
})

// ============ AI去水印（加权邻域采样） ============
router.post('/ai-remove', authMiddleware, (req, res) => {
  upload.single('image')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    var maskData = req.body.maskData ? JSON.parse(req.body.maskData) : []
    if (!file || maskData.length === 0) {
      return res.json(responseError('请上传图片并涂抹水印区域'))
    }
    aiRemoveWatermark(file.path, maskData).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: 'AI处理完成', data: { url: result.url, path: result.path } })
      } else {
        res.json(responseError(result.error || '处理失败'))
      }
    })
  })
})

// ============ OCR文字提取 ============
router.post('/ocr', authMiddleware, (req, res) => {
  upload.single('image')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    if (!file) return res.json(responseError('请上传图片'))
    extractText(file.path).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: '提取成功', data: { text: result.text } })
      } else {
        res.json(responseError(result.message || '提取失败'))
      }
    })
  })
})

// ============ 音频提取 ============
router.post('/extract-audio', authMiddleware, (req, res) => {
  upload.single('video')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    if (!file) return res.json(responseError('请上传视频'))
    extractAudio(file.path).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: '提取成功', data: { url: result.url, path: result.path } })
      } else {
        res.json(responseError(result.message || '提取失败'))
      }
    })
  })
})

// ============ 视频深度去水印 ============
router.post('/video-remove-watermark', authMiddleware, (req, res) => {
  upload.single('video')(req, res, function (err) {
    if (err) return res.json(responseError('上传失败'))
    var file = req.file
    var areas = req.body.areas ? JSON.parse(req.body.areas) : []
    if (!file) return res.json(responseError('请上传视频'))
    removeVideoWatermark(file.path, areas).then(function (result) {
      if (result.success) {
        res.json({ code: 0, msg: '处理完成', data: { url: result.url, path: result.path } })
      } else {
        res.json(responseError(result.message || '处理失败'))
      }
    })
  })
})

module.exports = router

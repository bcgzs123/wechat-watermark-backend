const express = require('express')
const { parseVideo, detectPlatform } = require('../services/videoParser')
const { getOrCreateUser, incrementParseCount, getParseCount } = require('../utils/db')
const { authMiddleware } = require('../routes/user')
const { responseSuccess, responseError } = require('../utils/response')

const router = express.Router()

// =========== 解析视频链接（需鉴权）==================
router.post('/parse', authMiddleware, async (req, res) => {
  const { url } = req.body
  if (!url) {
    return res.json(responseError('请提供链接'))
  }

  const user = getOrCreateUser(req.openid)
  const config = require('../config')
  const isVip = user.isVip && (!user.vipExpireTime || user.vipExpireTime > Date.now())
  const freeCount = user.parseCount || 0

  // 检查次数
  if (!isVip && freeCount >= config.freeParseCount) {
    return res.json(responseError('免费次数已用完，请开通VIP'))
  }

  const platform = detectPlatform(url)
  if (platform === 'unknown') {
    return res.json(responseError('暂不支持该平台，目前支持：抖音、快手、小红书'))
  }

  try {
    const result = await parseVideo(url)
    if (result.success) {
      // 增加解析次数
      incrementParseCount(req.openid)
      // 记录历史
      const db = require('../utils/db')
      const allData = db.readDB()
      allData.parseHistory.unshift({
        openid: req.openid,
        type: 'video',
        platform,
        title: result.title,
        url: result.videoUrl,
        cover: result.cover || '',
        musicUrl: result.musicUrl || '',
        author: result.author || '',
        time: new Date().toISOString()
      })
      if (allData.parseHistory.length > 200) allData.parseHistory = allData.parseHistory.slice(0, 200)
      db.writeDB(allData)

      return res.json(responseSuccess({
        title: result.title,
        cover: result.cover || '',
        videoUrl: result.videoUrl,
        musicUrl: result.musicUrl || '',
        author: result.author || '',
        platform
      }, '解析成功'))
    } else {
      return res.json(responseError(result.message || '解析失败'))
    }
  } catch (e) {
    return res.json(responseError('解析失败：' + e.message))
  }
})

// =========== 获取解析历史 ==================
router.get('/history', authMiddleware, (req, res) => {
  const db = require('../utils/db').readDB()
  const history = (db.parseHistory || [])
    .filter(h => h.openid === req.openid)
    .slice(0, 50)
  res.json(responseSuccess(history))
})

module.exports = router

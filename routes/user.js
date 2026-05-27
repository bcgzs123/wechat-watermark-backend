const express = require('express')
const jwt = require('jsonwebtoken')
const config = require('../config')
const { getOrCreateUser, isVip, canUsePaidFeature, useFreeTrial, incrementParseCount, getParseCount, setVip, redeemCode } = require('../utils/db')

const router = express.Router()

// ============ 生成JWT token ============
function generateToken(openid) {
  return jwt.sign({ openid }, config.jwtSecret, { expiresIn: '90d' })
}

// ============ 鉴权中间件 ============
function authMiddleware(req, res, next) {
  const token = req.headers['authorization'] || req.query.token || ''
  if (!token) {
    return res.json({ code: 401, msg: '请先登录', data: null })
  }
  try {
    const decoded = jwt.verify(token.replace('Bearer ', ''), config.jwtSecret)
    req.openid = decoded.openid
    next()
  } catch (e) {
    return res.json({ code: 401, msg: '登录已过期', data: null })
  }
}

// ============ 注册/登录（微信小程序 code 换 openid） ============
// 小程序端调用 wx.login() 获取 code，发送到这个接口
router.post('/login', async (req, res) => {
  const { code, nickname, avatar } = req.body
  if (!code) {
    return res.json({ code: -1, msg: '缺少 code', data: null })
  }

  try {
    // 使用测试 openid（正式环境需要用 code 调用微信接口换取 openid）
    // 开发阶段用 code 作为 openid 标识
    const openid = 'user_' + code

    const user = getOrCreateUser(openid)
    if (nickname) user.nickname = nickname
    if (avatar) user.avatar = avatar

    const token = generateToken(openid)
    res.json({
      code: 0,
      msg: 'ok',
      data: { token, user: { openid, id: user.id || null, isVip: user.isVip, nickname: user.nickname, parseCount: user.parseCount || 0 } }
    })
  } catch (e) {
    res.json({ code: -1, msg: '登录失败', data: null })
  }
})

// ============ 获取用户信息 ============
router.get('/info', authMiddleware, (req, res) => {
  const user = getOrCreateUser(req.openid)
  res.json({
    code: 0,
    msg: 'ok',
    data: {
      id: user.id || null,
      openid: req.openid,
      isVip: isVip(req.openid),
      vipExpireTime: user.vipExpireTime || null,
      parseCount: user.parseCount || 0,
      freeTrialUsed: user.freeTrialUsed || false,
      nickname: user.nickname || '',
      avatar: user.avatar || ''
    }
  })
})

// ============ 获取我的openid（方便用户告知管理员） ============
router.get('/my-openid', authMiddleware, (req, res) => {
  res.json({ code: 0, msg: 'ok', data: { openid: req.openid } })
})

// ============ 开通VIP ============
// 简化版：传入 type 直接开通（正式环境需要对接支付）
router.post('/vip/buy', authMiddleware, (req, res) => {
  const { type } = req.body // weekly / monthly / yearly / permanent
  const daysMap = { weekly: 7, monthly: 30, yearly: 365, permanent: -1 }
  const days = daysMap[type]
  if (!days) {
    return res.json({ code: -1, msg: '无效的类型', data: null })
  }

  setVip(req.openid, days)
  const user = getOrCreateUser(req.openid)
  res.json({ code: 0, msg: '开通成功', data: { isVip: true, vipExpireTime: user.vipExpireTime } })
})

// ============ 检查是否能使用付费功能 ============
router.get('/can-use-paid', authMiddleware, (req, res) => {
  const canUse = canUsePaidFeature(req.openid)
  res.json({ code: 0, data: { canUse, hasUsedTrial: getOrCreateUser(req.openid).freeTrialUsed || false } })
})

// ============ 消耗免费体验 ============
router.post('/use-trial', authMiddleware, (req, res) => {
  const ok = useFreeTrial(req.openid)
  res.json({ code: ok ? 0 : -1, msg: ok ? 'ok' : '已使用过免费体验', data: null })
})

// ============ 卡密激活VIP ============
router.post('/vip/redeem', authMiddleware, (req, res) => {
  const { code } = req.body
  if (!code) {
    return res.json({ code: -1, msg: '请输入卡密', data: null })
  }
  const result = redeemCode(req.openid, code)
  if (result.success) {
    const user = getOrCreateUser(req.openid)
    res.json({ code: 0, msg: result.msg, data: { isVip: true, vipExpireTime: user.vipExpireTime, type: result.type, days: result.days } })
  } else {
    res.json({ code: -1, msg: result.msg, data: null })
  }
})

// 导出鉴权中间件供其他路由使用
router.authMiddleware = authMiddleware
module.exports = router

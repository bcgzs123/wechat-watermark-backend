var express = require('express')
var jwt = require('jsonwebtoken')
var config = require('../config')
var { readDB, writeDB, getOrCreateUser, setVip, updateUser, createCodes, getAllCodes, deleteCode } = require('../utils/db')

var router = express.Router()

// 管理员鉴权
function adminAuth(req, res, next) {
  var key = req.headers['x-admin-key'] || req.query.adminKey || ''
  if (key !== config.adminKey) {
    return res.json({ code: 403, msg: '管理员密钥错误', data: null })
  }
  next()
}

// 生成管理员token
router.post('/login', function (req, res) {
  var key = req.body.adminKey || ''
  if (key !== config.adminKey) {
    return res.json({ code: 403, msg: '管理员密钥错误', data: null })
  }
  var token = jwt.sign({ role: 'admin' }, config.jwtSecret, { expiresIn: '30d' })
  res.json({ code: 0, msg: 'ok', data: { token: token } })
})

// 获取所有用户列表
router.get('/users', adminAuth, function (req, res) {
  var db = readDB()
  var users = []
  var keys = Object.keys(db.users || {})
  for (var i = 0; i < keys.length; i++) {
    var u = db.users[keys[i]]
    users.push({
      id: u.id || null,
      openid: u.openid,
      nickname: u.nickname || '',
      isVip: u.isVip || false,
      vipExpireTime: u.vipExpireTime || null,
      parseCount: u.parseCount || 0,
      freeTrialUsed: u.freeTrialUsed || false,
      createdAt: u.createdAt || 0
    })
  }
  // 按创建时间倒序
  users.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
  res.json({ code: 0, msg: 'ok', data: { total: users.length, users: users } })
})

// 查询单个用户
router.get('/user/:openid', adminAuth, function (req, res) {
  var openid = req.params.openid
  var user = getOrCreateUser(openid)
  res.json({ code: 0, msg: 'ok', data: user })
})

// 手动开通VIP（天数，-1为永久）
router.post('/set-vip', adminAuth, function (req, res) {
  var openid = req.body.openid
  var days = parseInt(req.body.days) || 30
  if (!openid) {
    return res.json({ code: -1, msg: '缺少openid', data: null })
  }
  setVip(openid, days)
  var user = getOrCreateUser(openid)
  var expireText = days === -1 ? '永久' : (days + '天')
  res.json({ code: 0, msg: '已为 ' + openid + ' 开通VIP ' + expireText, data: { isVip: true, vipExpireTime: user.vipExpireTime } })
})

// 手动增加/设置解析次数
router.post('/set-count', adminAuth, function (req, res) {
  var openid = req.body.openid
  var count = parseInt(req.body.count)
  var mode = req.body.mode || 'add' // add=累加, set=设置
  if (!openid || isNaN(count)) {
    return res.json({ code: -1, msg: '参数错误', data: null })
  }
  var user = getOrCreateUser(openid)
  if (mode === 'set') {
    updateUser(openid, { parseCount: count })
  } else {
    updateUser(openid, { parseCount: (user.parseCount || 0) + count })
  }
  user = getOrCreateUser(openid)
  res.json({ code: 0, msg: '已更新次数', data: { parseCount: user.parseCount } })
})

// 取消VIP
router.post('/cancel-vip', adminAuth, function (req, res) {
  var openid = req.body.openid
  if (!openid) {
    return res.json({ code: -1, msg: '缺少openid', data: null })
  }
  updateUser(openid, { isVip: false, vipExpireTime: null })
  res.json({ code: 0, msg: '已取消VIP', data: null })
})

// 删除用户
router.delete('/user/:openid', adminAuth, function (req, res) {
  var openid = req.params.openid
  var db = readDB()
  if (!db.users[openid]) {
    return res.json({ code: -1, msg: '用户不存在', data: null })
  }
  delete db.users[openid]
  writeDB(db)
  res.json({ code: 0, msg: '已删除', data: null })
})

// 获取统计信息
router.get('/stats', adminAuth, function (req, res) {
  var db = readDB()
  var users = db.users || {}
  var keys = Object.keys(users)
  var totalUsers = keys.length
  var vipCount = 0
  var todayUsers = 0
  var today = new Date()
  today.setHours(0, 0, 0, 0)
  var todayTs = today.getTime()

  for (var i = 0; i < keys.length; i++) {
    var u = users[keys[i]]
    if (u.isVip) vipCount++
    if (u.createdAt && u.createdAt >= todayTs) todayUsers++
  }

  res.json({
    code: 0,
    msg: 'ok',
    data: {
      totalUsers: totalUsers,
      vipCount: vipCount,
      todayNewUsers: todayUsers,
      orderCount: (db.vipOrders || []).length,
      codeCount: (db.codes || []).length
    }
  })
})

// ============ 卡密管理 ============

// 获取所有卡密
router.get('/codes', adminAuth, function (req, res) {
  var codes = getAllCodes()
  res.json({ code: 0, msg: 'ok', data: { total: codes.length, codes: codes } })
})

// 批量生成卡密
router.post('/codes/generate', adminAuth, function (req, res) {
  var type = req.body.type || 'monthly'
  var days = parseInt(req.body.days) || 30
  var count = parseInt(req.body.count) || 1

  if (count < 1 || count > 500) {
    return res.json({ code: -1, msg: '数量范围 1-500', data: null })
  }

  var newCodes = createCodes(type, days, count)
  res.json({ code: 0, msg: '成功生成 ' + count + ' 张卡密', data: { codes: newCodes } })
})

// 删除卡密
router.delete('/code/:code', adminAuth, function (req, res) {
  var code = req.params.code
  var ok = deleteCode(code)
  if (ok) {
    res.json({ code: 0, msg: '已删除', data: null })
  } else {
    res.json({ code: -1, msg: '卡密不存在', data: null })
  }
})

module.exports = router

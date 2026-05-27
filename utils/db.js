const fs = require('fs')
const path = require('path')

// 云端部署时使用持久化磁盘路径
const DIR = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'data')
  : path.join(__dirname, '..', 'data')
const DB_FILE = path.join(DIR, 'db.json')

// 初始化数据目录和文件
function initDB() {
  if (!fs.existsSync(DIR)) {
    fs.mkdirSync(DIR, { recursive: true })
  }
  if (!fs.existsSync(DB_FILE)) {
    const initData = {
      users: {},
      vipOrders: [],
      parseHistory: [],
      nextUserId: 1,
      codes: []  // 卡密列表 [{code, type, days, status:'unused'/'used', usedBy, usedAt, createdAt}]
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(initData, null, 2))
  }
}

// 读取数据库
function readDB() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8')
    return JSON.parse(raw)
  } catch (e) {
    return { users: {}, vipOrders: [], parseHistory: [] }
  }
}

// 写入数据库
function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2))
}

// ============ 用户操作 ============

// 获取或创建用户
function getOrCreateUser(openid) {
  const db = readDB()
  if (!db.users[openid]) {
    // 自增数字ID
    if (!db.nextUserId) db.nextUserId = 1
    const userId = db.nextUserId
    db.nextUserId++
    db.users[openid] = {
      id: userId,
      openid,
      nickname: '',
      avatar: '',
      isVip: false,
      vipExpireTime: null,
      freeTrialUsed: false,
      parseCount: 0,
      createdAt: Date.now()
    }
    writeDB(db)
  } else if (!db.users[openid].id) {
    // 历史用户补充 id
    if (!db.nextUserId) db.nextUserId = 1
    db.users[openid].id = db.nextUserId++
    writeDB(db)
  }
  return db.users[openid]
}

// 更新用户
function updateUser(openid, updates) {
  const db = readDB()
  if (!db.users[openid]) return null
  Object.assign(db.users[openid], updates)
  writeDB(db)
  return db.users[openid]
}

// 检查VIP
function isVip(openid) {
  const user = getOrCreateUser(openid)
  if (!user.isVip) return false
  if (user.vipExpireTime && user.vipExpireTime < Date.now()) {
    // 过期了
    updateUser(openid, { isVip: false })
    return false
  }
  return true
}

// 检查是否可以免费使用付费功能
function canUsePaidFeature(openid) {
  const user = getOrCreateUser(openid)
  if (user.isVip) return true
  return !user.freeTrialUsed
}

// 消耗免费体验
function useFreeTrial(openid) {
  const user = getOrCreateUser(openid)
  if (user.isVip) return true
  if (user.freeTrialUsed) return false
  updateUser(openid, { freeTrialUsed: true })
  return true
}

// 增加解析次数
function incrementParseCount(openid) {
  const user = getOrCreateUser(openid)
  user.parseCount = (user.parseCount || 0) + 1
  updateUser(openid, { parseCount: user.parseCount })
  return user.parseCount
}

// 获取用户解析次数
function getParseCount(openid) {
  const user = getOrCreateUser(openid)
  return user.parseCount || 0
}

// 设置VIP（购买后调用）
function setVip(openid, days) {
  const user = getOrCreateUser(openid)
  let expireTime
  if (days === -1) {
    // 永久
    expireTime = 999999999999
  } else {
    const current = user.vipExpireTime && user.vipExpireTime > Date.now()
      ? user.vipExpireTime
      : Date.now()
    expireTime = current + days * 24 * 60 * 60 * 1000
  }
  updateUser(openid, { isVip: true, vipExpireTime: expireTime })
  return true
}

// ============ 卡密操作 ============

// 生成随机卡密
function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 16; i++) {
    if (i > 0 && i % 4 === 0) code += '-'
    code += chars[Math.floor(Math.random() * chars.length)]
  }
  return code
}

// 批量生成卡密
function createCodes(type, days, count) {
  const db = readDB()
  if (!db.codes) db.codes = []
  const newCodes = []
  for (let i = 0; i < count; i++) {
    const code = generateCode()
    const item = {
      code,
      type,
      days,
      status: 'unused',
      usedBy: null,
      usedAt: null,
      createdAt: Date.now()
    }
    db.codes.push(item)
    newCodes.push(item)
  }
  writeDB(db)
  return newCodes
}

// 查询所有卡密
function getAllCodes() {
  const db = readDB()
  return (db.codes || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

// 删除卡密
function deleteCode(code) {
  const db = readDB()
  if (!db.codes) return false
  const idx = db.codes.findIndex(c => c.code === code)
  if (idx === -1) return false
  db.codes.splice(idx, 1)
  writeDB(db)
  return true
}

// 激活卡密
function redeemCode(openid, code) {
  const db = readDB()
  if (!db.codes) return { success: false, msg: '卡密不存在' }
  const card = db.codes.find(c => c.code === code)
  if (!card) return { success: false, msg: '卡密不存在' }
  if (card.status === 'used') return { success: false, msg: '该卡密已被使用' }

  // 激活VIP
  setVip(openid, card.days)

  // 标记已使用
  card.status = 'used'
  card.usedBy = openid
  card.usedAt = Date.now()
  writeDB(db)

  const daysText = card.days === -1 ? '永久' : card.days + '天'
  return { success: true, msg: '激活成功，获得VIP ' + daysText, type: card.type, days: card.days }
}

module.exports = {
  initDB,
  readDB,
  writeDB,
  getOrCreateUser,
  updateUser,
  isVip,
  canUsePaidFeature,
  useFreeTrial,
  incrementParseCount,
  getParseCount,
  setVip,
  // 卡密
  createCodes,
  getAllCodes,
  deleteCode,
  redeemCode
}

module.exports = {
  port: process.env.PORT || 3000,
  jwtSecret: process.env.JWT_SECRET || 'aleleboy_wechat_watermark_2026',
  // 管理员密钥（用于手动开通VIP等操作）
  adminKey: process.env.ADMIN_KEY || 'lms051119',
  // 客服微信号
  serviceWechat: 'aleleboy',
  // 备用视频解析API（自建解析优先，这些作为降级备用）
  videoParseApis: [
    { name: 'bugpk-douyin', url: 'https://api.bugpk.com/api/douyin/video', type: 'GET', key: null },
    { name: 'bugpk-kuaishou', url: 'https://api.bugpk.com/api/kuaishou/video', type: 'GET', key: null },
    { name: 'bugpk-xiaohongshu', url: 'https://api.bugpk.com/api/xiaohongshu/video', type: 'GET', key: null },
  ],
  // OCR API
  ocrApi: 'https://api.oioweb.cn/api/ocr/general',
  // 增强API（备用）
  enhanceApi: 'https://api.example.com/enhance',
  // 音频提取API（备用）
  audioApi: 'https://api.example.com/extract-audio',
  // VIP价格（分）
  vipPrices: {
    weekly: 190,    // 1.9元
    monthly: 390,   // 3.9元
    yearly: 1990,   // 19.9元
    permanent: 3990 // 39.9元
  },
  // 免费次数
  freeParseCount: 3,
  // 请求超时ms（直连解析可能较慢）
  requestTimeout: 15000
}

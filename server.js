const express = require('express')
const cors = require('cors')
const path = require('path')
const { responseSuccess, responseError } = require('./utils/response')
const videoRoutes = require('./routes/video')
const imageRoutes = require('./routes/image')
const userRoutes = require('./routes/user')
const adminRoutes = require('./routes/admin')
const { initDB } = require('./utils/db')

const app = express()
const PORT = require('./config').port || 3000

// 初始化数据库
initDB()

app.use(cors())
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: true, limit: '50mb' }))

// 静态文件（云端部署时使用持久化磁盘路径）
const uploadsPath = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'uploads')
  : path.join(__dirname, 'uploads')
if (!require('fs').existsSync(uploadsPath)) {
  require('fs').mkdirSync(uploadsPath, { recursive: true })
}
app.use('/uploads', express.static(uploadsPath))

// 管理后台页面
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'))
})

// 健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok', name: '阿乐一键免费去水印后端', version: '1.0.0' })
})

// 路由
app.use('/api/video', videoRoutes)
app.use('/api/image', imageRoutes)
app.use('/api/user', userRoutes)
app.use('/api/admin', adminRoutes)

// 404
app.use((req, res) => {
  res.status(404).json(responseError('接口不存在'))
})

// 错误处理
app.use((err, req, res, next) => {
  console.error('Error:', err.message)
  res.status(500).json(responseError('服务器内部错误'))
})

app.listen(PORT, () => {
  console.log(`🚀 阿乐一键免费去水印后端启动成功，端口: ${PORT}`)
  console.log(`📡 健康检查: http://localhost:${PORT}/health`)
})

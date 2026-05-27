FROM node:18-slim

# 安装 ffmpeg（音频提取和视频去水印需要）
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 先复制 package.json，利用 Docker 缓存加速构建
COPY package*.json ./
RUN npm install

# 复制全部代码
COPY . .

# 确保持久化目录存在
RUN mkdir -p /data/uploads /data/data

EXPOSE 3000

CMD ["node", "server.js"]

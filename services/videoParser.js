const config = require('../config')

// ============ 移动端UA ============
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1'
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// ============ 平台检测 ============
function detectPlatform(url) {
  if (!url) return 'unknown'
  if (/douyin|iesdouyin/i.test(url)) return 'douyin'
  if (/kuaishou|chenzhongtech|gifshow/i.test(url)) return 'kuaishou'
  if (/xiaohongshu|xhslink/i.test(url)) return 'xiaohongshu'
  if (/bilibili|b23\.tv/i.test(url)) return 'bilibili'
  if (/weibo\.com|weibo\.cn/i.test(url)) return 'weibo'
  if (/pipix|pipixia/i.test(url)) return 'pipixia'
  return 'unknown'
}

// ============ 通用 fetch 封装 ============
async function fetchWithTimeout(url, options = {}, timeout = config.requestTimeout) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    clearTimeout(timer)
    return res
  } catch (e) {
    clearTimeout(timer)
    throw e
  }
}

// ============ 短链重定向解析 ============
async function resolveRedirect(url) {
  try {
    const res = await fetchWithTimeout(url, {
      redirect: 'manual',
      headers: { 'User-Agent': MOBILE_UA }
    })
    const location = res.headers.get('location')
    if (location) return location
    return url
  } catch (e) {
    // 有些请求即使设置了 redirect: 'manual' 也会抛异常
    return url
  }
}

// =============================================================
//  抖音（Douyin）- 直接解析
// =============================================================
async function parseDouyinDirect(url) {
  try {
    // 1. 解析短链接
    let finalUrl = url
    if (/v\.douyin\.com/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

    // 2. 获取视频页面
    const pageRes = await fetchWithTimeout(finalUrl, {
      headers: {
        'User-Agent': MOBILE_UA,
        'Referer': 'https://www.douyin.com/',
        'Cookie': '' // 空cookie也可以获取基本数据
      }
    })
    const html = await pageRes.text()

    // 3. 尝试 RENDER_DATA
    let data = null
    const renderMatch = html.match(/<script[^>]*id="RENDER_DATA"[^>]*>([^<]+)<\/script>/)
    if (renderMatch) {
      try {
        data = JSON.parse(decodeURIComponent(renderMatch[1]))
      } catch (e) { /* 忽略 */ }
    }

    // 4. 尝试 __UNIVERSAL_INITIAL_STATE__（新版本）
    if (!data) {
      const ssrMatch = html.match(/window\[['"]__UNIVERSAL_INITIAL_STATE__['"]\]\s*=\s*({.+?})\s*<\/script>/s)
      if (!ssrMatch) {
        const ssrMatch2 = html.match(/__UNIVERSAL_INITIAL_STATE__\s*=\s*(\{.+?\})\s*;?\s*\(function/s)
        if (ssrMatch2) {
          try { data = JSON.parse(ssrMatch2[1]) } catch (e) { /* 忽略 */ }
        }
      } else {
        try { data = JSON.parse(ssrMatch[1]) } catch (e) { /* 忽略 */ }
      }
    }

    // 5. 尝试全局 SELF_DEFINED 变量（新版抖音）
    if (!data) {
      const selfMatch = html.match(/self\.__pace_f\.push\(\[1,"a:([^"]+)"\]\)/)
      if (selfMatch) {
        // 有页面加载了但数据需要异步 - 无法直接提取
      }
    }

    // 6. 从 RENDER_DATA 中提取视频信息
    let videoUrl = ''
    let cover = ''
    let title = '抖音视频'
    let author = ''

    if (data) {
      // 结构1: app.videoDetail.video (旧版)
      const videoInfo = data?.app?.videoDetail?.video || data?.videoDetail?.video || {}
      // 结构2: 31?.video?.[videoId]?.video (新版)
      const videoIdData = data?.['31']?.video

      // 尝试多种路径提取视频URL
      videoUrl = videoInfo?.playAddr?.[0]?.src
        || videoInfo?.playApi
        || videoInfo?.bitRateList?.[0]?.playAddr?.[0]?.src
        || videoInfo?.bitRateList?.[0]?.playApi
        || ''

      // 新版结构中的视频URL
      if (!videoUrl && videoIdData) {
        const vid = Object.keys(videoIdData)[0]
        if (vid) {
          const vData = videoIdData[vid]?.video
          videoUrl = vData?.playAddr?.[0]?.src
            || vData?.bitRateList?.[0]?.playAddr?.[0]?.src
            || vData?.playApi
            || ''
        }
      }

      // 搜索所有可能包含视频URL的对象
      if (!videoUrl) {
        videoUrl = findVideoUrlInData(data)
      }

      title = videoInfo?.desc || data?.app?.videoDetail?.desc || title
      cover = videoInfo?.cover?.[0]?.url || videoInfo?.coverUrl || ''
      author = videoInfo?.author?.nickname || videoInfo?.authorName || ''
    }

    // 7. 如果从 data 中没有提取到，尝试从HTML直接正则提取
    if (!videoUrl) {
      // 尝试提取 play_addr 的JSON
      const playAddrMatch = html.match(/play_addr["']\s*:\s*\{[^}]+"url_list"\s*:\s*\["([^"]+)"/)
      if (playAddrMatch) videoUrl = playAddrMatch[1]

      // 尝试提取 download_addr
      const downloadMatch = html.match(/download_addr["']\s*:\s*\{[^}]+"url_list"\s*:\s*\["([^"]+)"/)
      if (!videoUrl && downloadMatch) videoUrl = downloadMatch[1]
    }

    // 8. 尝试搜索页面中所有视频URL
    if (!videoUrl) {
      const urlMatch = html.match(/https?:\/\/[^"'\s]+\.douyinvod\.com\/[^"'\s]+/)
      if (urlMatch) videoUrl = urlMatch[0]
    }

    if (videoUrl) {
      // 替换水印URL中的watermark=1为watermark=0（去水印）
      videoUrl = videoUrl.replace(/watermark=1/g, 'watermark=0')
      videoUrl = videoUrl.replace(/playwm\//g, 'play/')

      return {
        success: true,
        platform: 'douyin',
        title,
        cover,
        videoUrl: cleanUrl(videoUrl),
        musicUrl: data?.app?.videoDetail?.music?.playUrl || '',
        author,
        desc: title
      }
    }

    return null
  } catch (e) {
    console.error('[Douyin Direct] 解析异常:', e.message)
    return null
  }
}

// 递归搜索JSON中可能包含的视频URL
function findVideoUrlInData(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 5) return ''
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findVideoUrlInData(item, depth + 1)
      if (found) return found
    }
    return ''
  }

  for (const key of Object.keys(obj)) {
    if (!obj[key]) continue
    if (typeof obj[key] === 'string') {
      // 检查是否是抖音视频URL
      if (/(?:douyinvod|ixigua|bytecdn|pstatp)\.com/i.test(obj[key]) && obj[key].length > 50) {
        return obj[key]
      }
      // 检查是否是包含 uri / url_list 的视频地址
      if (key === 'uri' && obj[key].length > 20 && !obj[key].includes('http')) {
        // 可能是加密的视频路径，需要配合 host 前缀
      }
    }
    if (typeof obj[key] === 'object') {
      const found = findVideoUrlInData(obj[key], depth + 1)
      if (found) return found
    }
  }
  return ''
}

// =============================================================
//  快手（Kuaishou）- 直接解析
// =============================================================
async function parseKuaishouDirect(url) {
  try {
    // 1. 解析短链接
    let finalUrl = url
    if (/v\.kuaishou\.com/i.test(url) || /kuaishou\.com\/short-video/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

    // 2. 获取视频页面
    const pageRes = await fetchWithTimeout(finalUrl, {
      headers: {
        'User-Agent': MOBILE_UA,
        'Referer': 'https://www.kuaishou.com/'
      }
    })
    const html = await pageRes.text()

    let videoUrl = ''
    let cover = ''
    let title = '快手视频'
    let author = ''

    // 3. 尝试提取 __INITIAL_STATE__
    const stateMatch = html.match(/window\[['"]__INITIAL_STATE__['"]\]\s*=\s*(\{[^<]+?\})\s*<\/script>/s)
    if (stateMatch) {
      try {
        const state = JSON.parse(stateMatch[1])
        const photo = state?.video?.photo || state?.photo || state?.currentVideoInfo || {}
        videoUrl = photo?.mainUrl || photo?.photoUrl || photo?.url || ''
        cover = photo?.coverUrl || photo?.thumbnailUrl || ''
        title = photo?.caption || photo?.title || title
        author = photo?.userName || photo?.authorName || ''
      } catch (e) { /* 忽略 */ }
    }

    // 4. 尝试从HTML提取 JS 中的视频数据
    if (!videoUrl) {
      // 搜索 srcNoMark（无水印地址）
      const srcMatch = html.match(/srcNoMark["']\s*:\s*["']([^"']+)["']/)
      if (srcMatch) videoUrl = srcMatch[1]

      // 搜索 photoUrl
      if (!videoUrl) {
        const photoMatch = html.match(/photoUrl["']\s*:\s*["']([^"']+)["']/)
        if (photoMatch) videoUrl = photoMatch[1]
      }
    }

    // 5. 尝试从所有嵌入数据中搜索视频URL
    if (!videoUrl) {
      // Kuaishou video CDN domains
      const cdnMatch = html.match(/https?:\/\/[^"'\s]+\.(?:txcdntx|kwimgs|yximgs|kuaishou\.com)\/[^"'\s]*video[^"'\s]*\.mp4[^"'\s]*/)
      if (cdnMatch) videoUrl = cdnMatch[0]
    }

    // 6. 尝试提取标题和作者
    if (title === '快手视频') {
      const titleMatch = html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/)
      if (titleMatch) title = titleMatch[1].substring(0, 100)
    }

    // 7. 尝试提取封面
    if (!cover) {
      const ogImage = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)
      if (ogImage) cover = ogImage[1]
    }

    if (videoUrl) {
      return {
        success: true,
        platform: 'kuaishou',
        title,
        cover,
        videoUrl: cleanUrl(videoUrl),
        musicUrl: '',
        author,
        desc: title
      }
    }

    return null
  } catch (e) {
    console.error('[Kuaishou Direct] 解析异常:', e.message)
    return null
  }
}

// =============================================================
//  小红书（Xiaohongshu）- 直接解析
// =============================================================
async function parseXiaohongshuDirect(url) {
  try {
    // 1. 解析短链接
    let finalUrl = url
    if (/xhslink\.com/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

    // 2. 获取笔记页面
    const pageRes = await fetchWithTimeout(finalUrl, {
      headers: {
        'User-Agent': MOBILE_UA,
        'Referer': 'https://www.xiaohongshu.com/',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    })
    const html = await pageRes.text()

    let videoUrl = ''
    let cover = ''
    let title = '小红书视频'
    let author = ''

    // 3. 尝试提取 __INITIAL_STATE__
    const stateMatch = html.match(/window\[['"]__INITIAL_STATE__['"]\]\s*=\s*(\{[^<]+?\})\s*<\/script>/s)
    if (stateMatch) {
      try {
        // 清理 JavaScript 对象中的 undefined 使其可解析
        const cleaned = stateMatch[1].replace(/undefined/g, 'null')
        const state = JSON.parse(cleaned)
        const noteData = state?.note?.noteDetailMap
        if (noteData) {
          const noteKey = Object.keys(noteData)[0]
          if (noteKey) {
            const note = noteData[noteKey]?.note
            videoUrl = note?.video?.media?.stream?.h264?.[0]?.masterUrl
              || note?.video?.media?.stream?.h265?.[0]?.masterUrl
              || note?.video?.url
              || ''
            cover = note?.imageList?.[0]?.urlDefault || note?.imageList?.[0]?.url || note?.cover?.url || ''
            title = note?.title || note?.displayTitle || title
            author = note?.user?.nickname || note?.user?.nickName || ''
          }
        }
      } catch (e) {
        console.error('[XHS] INITIAL_STATE 解析失败:', e.message)
      }
    }

    // 4. 尝试从HTML提取
    if (!videoUrl) {
      // 搜索视频URL模式
      const videoMatch = html.match(/masterUrl["']\s*:\s*["']([^"']+)["']/)
      if (videoMatch) videoUrl = videoMatch[1]

      // 搜索 .mp4 链接
      if (!videoUrl) {
        const mp4Match = html.match(/https?:\/\/[^"'\s]+\.xhscdn\.com\/[^"'\s]+\.mp4[^"'\s]*/)
        if (!mp4Match) {
          const mp4Match2 = html.match(/https?:\/\/[^"'\s]+\.xiaohongshu\.com\/[^"'\s]+\.mp4[^"'\s]*/)
          if (mp4Match2) videoUrl = mp4Match2[0]
        } else {
          videoUrl = mp4Match[0]
        }
      }
    }

    // 5. 提取标题
    if (title === '小红书视频') {
      const titleMatch = html.match(/<meta[^>]+name="og:title"[^>]+content="([^"]+)"/)
      if (titleMatch) title = titleMatch[1]
    }

    if (!cover) {
      const ogImage = html.match(/<meta[^>]+name="og:image"[^>]+content="([^"]+)"/)
      if (ogImage) cover = ogImage[1]
    }

    if (videoUrl) {
      return {
        success: true,
        platform: 'xiaohongshu',
        title,
        cover,
        videoUrl: cleanUrl(videoUrl),
        musicUrl: '',
        author,
        desc: title
      }
    }

    return null
  } catch (e) {
    console.error('[Xiaohongshu Direct] 解析异常:', e.message)
    return null
  }
}

// =============================================================
//  备用API：BugPk（免费开源，目前可用）
// =============================================================
async function tryBugPk(url, platform) {
  const apiMap = {
    douyin: 'https://api.bugpk.com/api/douyin/video',
    kuaishou: 'https://api.bugpk.com/api/kuaishou/video',
    xiaohongshu: 'https://api.bugpk.com/api/xiaohongshu/video'
  }

  const apiUrl = apiMap[platform]
  if (!apiUrl) return null

  try {
    const res = await fetchWithTimeout(`${apiUrl}?url=${encodeURIComponent(url)}`, {
      headers: { 'User-Agent': MOBILE_UA }
    })
    const json = await res.json()

    // 提取音乐URL（可能是字符串或对象 { url, name, artist }）
    function extractMusicUrl(data) {
      const music = data.music_url || data.music
      if (!music) return ''
      if (typeof music === 'string') return music
      if (typeof music === 'object') return music.url || music.playUrl || ''
      return ''
    }

    // BugPk 返回格式: { code: 200, data: { video_url, title, cover, ... } }
    if (json && json.code === 200 && json.data) {
      return {
        success: true,
        platform,
        title: json.data.title || '无水印视频',
        cover: json.data.cover || json.data.video_cover || '',
        videoUrl: json.data.video_url || json.data.url || json.data.video || '',
        musicUrl: extractMusicUrl(json.data),
        author: json.data.author || json.data.author_name || '',
        desc: json.data.title || json.data.desc || ''
      }
    }

    // 也尝试 code === 0 的格式
    if (json && json.code === 0 && json.data) {
      return {
        success: true,
        platform,
        title: json.data.title || json.msg || '无水印视频',
        cover: json.data.cover || '',
        videoUrl: json.data.video_url || json.data.url || json.data.video || '',
        musicUrl: extractMusicUrl(json.data),
        author: json.data.author || '',
        desc: json.data.title || ''
      }
    }
    return null
  } catch (e) {
    return null
  }
}

// =============================================================
//  备用API：iFire（免费聚合解析）
// =============================================================
async function tryIFire(url, platform) {
  try {
    const res = await fetchWithTimeout(
      `https://api.ifire.github.io/api/video?url=${encodeURIComponent(url)}`,
      { headers: { 'User-Agent': MOBILE_UA } }
    )
    const json = await res.json()
    if (json && (json.video_url || json.url || (json.data && json.data.video_url))) {
      // 提取音乐URL（可能是字符串或对象）
      const rawMusic = json.music_url || (json.data && json.data.music)
      const musicUrl = typeof rawMusic === 'object' ? (rawMusic.url || rawMusic.playUrl || '') : (rawMusic || '')

      return {
        success: true,
        platform,
        title: json.title || json.data?.title || '无水印视频',
        cover: json.cover || json.data?.cover || '',
        videoUrl: json.video_url || json.url || json.data?.video_url || '',
        musicUrl,
        author: json.author || json.data?.author || '',
        desc: json.desc || json.title || ''
      }
    }
    return null
  } catch (e) {
    return null
  }
}

// =============================================================
//  主解析函数（直接解析优先 → 备用API降级）
// =============================================================
async function parseVideo(url) {
  const platform = detectPlatform(url)
  if (!url || platform === 'unknown') {
    return { success: false, message: '不支持该平台链接，目前支持：抖音、快手、小红书' }
  }

  const errors = []

  // 第一优先：自建直接解析（最快、最稳定、不依赖第三方）
  const directParsers = {
    douyin: parseDouyinDirect,
    kuaishou: parseKuaishouDirect,
    xiaohongshu: parseXiaohongshuDirect
  }

  const directParser = directParsers[platform]
  if (directParser) {
    try {
      const result = await directParser(url)
      if (result && result.success && result.videoUrl) {
        console.log(`[Parser] ${platform} 直接解析成功`)
        return result
      }
      if (result?.message) errors.push(`直接解析：${result.message}`)
    } catch (e) {
      errors.push(`直接解析：${e.message}`)
    }
  }

  // 第二优先：BugPk API
  try {
    const bpResult = await tryBugPk(url, platform)
    if (bpResult && bpResult.success && bpResult.videoUrl) {
      console.log(`[Parser] ${platform} BugPk 解析成功`)
      return bpResult
    }
  } catch (e) {
    errors.push(`BugPk: ${e.message}`)
  }

  // 第三优先：iFire 备用
  try {
    const ifResult = await tryIFire(url, platform)
    if (ifResult && ifResult.success && ifResult.videoUrl) {
      console.log(`[Parser] ${platform} iFire 解析成功`)
      return ifResult
    }
  } catch (e) {
    errors.push(`iFire: ${e.message}`)
  }

  return {
    success: false,
    message: `解析失败，可能是链接已失效或不支持该格式。${errors.length ? ' (详情: ' + errors.join('; ') + ')' : ''}`
  }
}

// ============ 工具函数：清理URL ============
function cleanUrl(url) {
  if (!url) return ''
  // 处理 HTML 实体
  url = url.replace(/&amp;/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\u002F/g, '/')

  // 如果URL以 // 开头，添加 https:
  if (url.startsWith('//')) {
    url = 'https:' + url
  }
  return url
}

module.exports = {
  parseVideo,
  detectPlatform
}

const config = require('../config')

// ============ 移动端UA ============
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1'
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// ===================== 平台检测 =====================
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

// ===================== 通用 fetch =====================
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

// ===================== 短链重定向解析 =====================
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
    return url
  }
}

// ============================================================
//  主力 API：BugPk（免费、无需 Key、2026年5月实测可用）
//  返回格式：{ code: 200, data: { title, cover, url, author, music, ... } }
// ============================================================
async function tryBugPk(url, platform) {
  const apiMap = {
    douyin: 'https://api.bugpk.com/api/douyin/video',
    kuaishou: 'https://api.bugpk.com/api/kuaishou/video',
    xiaohongshu: 'https://api.bugpk.com/api/xhsjx'
  }

  const apiUrl = apiMap[platform]
  if (!apiUrl) return null

  try {
    const res = await fetchWithTimeout(`${apiUrl}?url=${encodeURIComponent(url)}`, {
      headers: { 'User-Agent': DESKTOP_UA }
    })
    const json = await res.json()

    if (json && json.code === 200 && json.data) {
      const d = json.data
      // 提取音乐 URL
      let musicUrl = ''
      if (d.music) {
        musicUrl = typeof d.music === 'string' ? d.music : (d.music.url || d.music.playUrl || '')
      }

      return {
        success: true,
        platform,
        title: d.title || d.desc || '无水印视频',
        cover: d.cover || '',
        videoUrl: d.url || d.video_url || '',
        musicUrl,
        author: (d.author && d.author.name) || d.author_name || '',
        desc: d.desc || d.title || ''
      }
    }

    // 有些旧版接口返回 code: 0
    if (json && json.code === 0 && json.data) {
      const d = json.data
      return {
        success: true,
        platform,
        title: d.title || '无水印视频',
        cover: d.cover || '',
        videoUrl: d.url || d.video_url || '',
        musicUrl: '',
        author: (d.author && d.author.name) || d.author_name || '',
        desc: d.desc || d.title || ''
      }
    }

    return null
  } catch (e) {
    console.error(`[BugPk] ${platform} 请求失败:`, e.message)
    return null
  }
}

// ============================================================
//  备用 API：iFire 免费聚合解析
// ============================================================
async function tryIFire(url, platform) {
  try {
    const res = await fetchWithTimeout(
      `https://api.ifire.github.io/api/video?url=${encodeURIComponent(url)}`,
      { headers: { 'User-Agent': MOBILE_UA } }
    )
    const json = await res.json()
    if (json && (json.video_url || json.url || (json.data && json.data.video_url))) {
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

// ============================================================
//  抖音直接解析（备用方案，不依赖第三方）
// ============================================================
async function parseDouyinDirect(url) {
  try {
    let finalUrl = url
    if (/v\.douyin\.com/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

    const pageRes = await fetchWithTimeout(finalUrl, {
      headers: {
        'User-Agent': MOBILE_UA,
        'Referer': 'https://www.douyin.com/'
      }
    })
    const html = await pageRes.text()

    let data = null

    // 尝试 RENDER_DATA
    const renderMatch = html.match(/<script[^>]*id="RENDER_DATA"[^>]*>([^<]+)<\/script>/)
    if (renderMatch) {
      try { data = JSON.parse(decodeURIComponent(renderMatch[1])) } catch (e) {}
    }

    // 尝试 __UNIVERSAL_INITIAL_STATE__
    if (!data) {
      const ssrMatch = html.match(/window\[['"]__UNIVERSAL_INITIAL_STATE__['"]\]\s*=\s*({.+?})\s*<\/script>/s)
      if (ssrMatch) {
        try { data = JSON.parse(ssrMatch[1]) } catch (e) {}
      }
    }

    let videoUrl = ''
    let cover = ''
    let title = '抖音视频'
    let author = ''

    if (data) {
      const videoInfo = data?.app?.videoDetail?.video || data?.videoDetail?.video || {}
      const videoIdData = data?.['31']?.video

      videoUrl = videoInfo?.playAddr?.[0]?.src
        || videoInfo?.playApi
        || videoInfo?.bitRateList?.[0]?.playAddr?.[0]?.src
        || videoInfo?.bitRateList?.[0]?.playApi
        || ''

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

      if (!videoUrl) {
        videoUrl = findVideoUrlInData(data)
      }

      title = videoInfo?.desc || data?.app?.videoDetail?.desc || title
      cover = videoInfo?.cover?.[0]?.url || videoInfo?.coverUrl || ''
      author = videoInfo?.author?.nickname || videoInfo?.authorName || ''
    }

    // 从 HTML 正则提取
    if (!videoUrl) {
      const playAddrMatch = html.match(/play_addr["']\s*:\s*\{[^}]+"url_list"\s*:\s*\["([^"]+)"/)
      if (playAddrMatch) videoUrl = playAddrMatch[1]
    }
    if (!videoUrl) {
      const downloadMatch = html.match(/download_addr["']\s*:\s*\{[^}]+"url_list"\s*:\s*\["([^"]+)"/)
      if (downloadMatch) videoUrl = downloadMatch[1]
    }
    if (!videoUrl) {
      const urlMatch = html.match(/https?:\/\/[^"'\s]+\.douyinvod\.com\/[^"'\s]+/)
      if (urlMatch) videoUrl = urlMatch[0]
    }

    if (videoUrl) {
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
      if (/(?:douyinvod|ixigua|bytecdn|pstatp)\.com/i.test(obj[key]) && obj[key].length > 50) {
        return obj[key]
      }
    }
    if (typeof obj[key] === 'object') {
      const found = findVideoUrlInData(obj[key], depth + 1)
      if (found) return found
    }
  }
  return ''
}

// ============================================================
//  快手直接解析（备用方案）
// ============================================================
async function parseKuaishouDirect(url) {
  try {
    let finalUrl = url
    if (/v\.kuaishou\.com/i.test(url) || /kuaishou\.com\/short-video/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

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

    const stateMatch = html.match(/window\[['"]__INITIAL_STATE__['"]\]\s*=\s*(\{[^<]+?\})\s*<\/script>/s)
    if (stateMatch) {
      try {
        const state = JSON.parse(stateMatch[1])
        const photo = state?.video?.photo || state?.photo || state?.currentVideoInfo || {}
        videoUrl = photo?.mainUrl || photo?.photoUrl || photo?.url || ''
        cover = photo?.coverUrl || photo?.thumbnailUrl || ''
        title = photo?.caption || photo?.title || title
        author = photo?.userName || photo?.authorName || ''
      } catch (e) {}
    }

    if (!videoUrl) {
      const srcMatch = html.match(/srcNoMark["']\s*:\s*["']([^"']+)["']/)
      if (srcMatch) videoUrl = srcMatch[1]
    }
    if (!videoUrl) {
      const photoMatch = html.match(/photoUrl["']\s*:\s*["']([^"']+)["']/)
      if (photoMatch) videoUrl = photoMatch[1]
    }
    if (!videoUrl) {
      const cdnMatch = html.match(/https?:\/\/[^"'\s]+\.(?:txcdntx|kwimgs|yximgs|kuaishou\.com)\/[^"'\s]*video[^"'\s]*\.mp4[^"'\s]*/)
      if (cdnMatch) videoUrl = cdnMatch[0]
    }

    if (title === '快手视频') {
      const titleMatch = html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/)
      if (titleMatch) title = titleMatch[1].substring(0, 100)
    }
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

// ============================================================
//  小红书直接解析（备用方案）
// ============================================================
async function parseXiaohongshuDirect(url) {
  try {
    let finalUrl = url
    if (/xhslink\.com/i.test(url)) {
      finalUrl = await resolveRedirect(url)
    }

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

    const stateMatch = html.match(/window\[['"]__INITIAL_STATE__['"]\]\s*=\s*(\{[^<]+?\})\s*<\/script>/s)
    if (stateMatch) {
      try {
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

    if (!videoUrl) {
      const videoMatch = html.match(/masterUrl["']\s*:\s*["']([^"']+)["']/)
      if (videoMatch) videoUrl = videoMatch[1]
    }
    if (!videoUrl) {
      const mp4Match = html.match(/https?:\/\/[^"'\s]+\.xhscdn\.com\/[^"'\s]+\.mp4[^"'\s]*/)
      if (mp4Match) { videoUrl = mp4Match[0] }
      else {
        const mp4Match2 = html.match(/https?:\/\/[^"'\s]+\.xiaohongshu\.com\/[^"'\s]+\.mp4[^"'\s]*/)
        if (mp4Match2) videoUrl = mp4Match2[0]
      }
    }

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

// ============================================================
//  主解析函数
//  策略：BugPk API（主力）→ 直接解析（备用）→ iFire（最后兜底）
// ============================================================
async function parseVideo(url) {
  const platform = detectPlatform(url)
  if (!url || platform === 'unknown') {
    return { success: false, message: '不支持该平台链接，目前支持：抖音、快手、小红书、B站、微博、皮皮虾' }
  }

  const errors = []

  // 第一优先：BugPk API（2026年5月实测可用）
  console.log(`[Parser] 尝试 BugPk API 解析 ${platform}...`)
  try {
    const bpResult = await tryBugPk(url, platform)
    if (bpResult && bpResult.success && bpResult.videoUrl) {
      console.log(`[Parser] BugPk ${platform} 解析成功`)
      return bpResult
    }
  } catch (e) {
    errors.push(`BugPk: ${e.message}`)
  }

  // 第二优先：直接解析（不依赖第三方，速度最快）
  const directParsers = {
    douyin: parseDouyinDirect,
    kuaishou: parseKuaishouDirect,
    xiaohongshu: parseXiaohongshuDirect
  }

  const directParser = directParsers[platform]
  if (directParser) {
    console.log(`[Parser] 尝试直接解析 ${platform}...`)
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

  // 第三优先：iFire 免费聚合
  try {
    const ifResult = await tryIFire(url, platform)
    if (ifResult && ifResult.success && ifResult.videoUrl) {
      console.log(`[Parser] iFire ${platform} 解析成功`)
      return ifResult
    }
  } catch (e) {
    errors.push(`iFire: ${e.message}`)
  }

  return {
    success: false,
    message: `解析失败，可能链接已失效或不支持该格式。${errors.length ? ' (详情: ' + errors.join('; ') + ')' : ''}`
  }
}

// ===================== 清理 URL =====================
function cleanUrl(url) {
  if (!url) return ''
  url = url.replace(/&amp;/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\u002F/g, '/')

  if (url.startsWith('//')) {
    url = 'https:' + url
  }
  return url
}

module.exports = {
  parseVideo,
  detectPlatform
}

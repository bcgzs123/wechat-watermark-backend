module.exports = {
  responseSuccess: function (data, msg) {
    return { code: 0, msg: msg || 'success', data: data != null ? data : null }
  },
  responseError: function (msg, code) {
    return { code: code || -1, msg: msg || '请求失败', data: null }
  },
  successWithData: function (res, data, msg) {
    res.json({ code: 0, msg: msg || 'success', data: data != null ? data : null })
  },
  errorWithMsg: function (res, msg, code) {
    res.json({ code: code || -1, msg: msg || '请求失败', data: null })
  }
}

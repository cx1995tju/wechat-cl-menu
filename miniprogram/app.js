const env = require('./env')
App({
  onLaunch() {
    wx.cloud.init(env ? { env } : {})
  }
})

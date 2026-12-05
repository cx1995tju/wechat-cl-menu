// This is the public AppID from the mini program's project.config.json.
const appid = 'wxe3a24ede8d1bb66f'
const base = 'https://api.weixin.qq.com/cgi-bin/'
let cachedToken
let expiresAt = 0
let fetchingToken

async function post(path, payload, stage) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    redirect: 'error',
    signal: AbortSignal.timeout(1800),
    body: JSON.stringify(payload)
  })
  if (!response.ok) throw new Error(stage + ' HTTP ' + response.status)
  const data = await response.json()
  if (data.errcode) {
    // Keep token-bearing URLs and credential values out of logs.
    throw Object.assign(new Error(stage + ' 微信错误 ' + data.errcode), {code: data.errcode})
  }
  return data
}

async function accessToken(secret) {
  if (cachedToken && Date.now() < expiresAt) return cachedToken
  if (!fetchingToken) {
    fetchingToken = post('stable_token', {
      grant_type: 'client_credential', appid, secret, force_refresh: false
    }, '获取凭据').then(result => {
      if (!result.access_token || !(result.expires_in > 0)) throw new Error('微信未返回有效凭据')
      cachedToken = result.access_token
      expiresAt = Date.now() + Math.max(0, result.expires_in - 60) * 1000
      return cachedToken
    }).finally(() => { fetchingToken = undefined })
  }
  return fetchingToken
}

exports.send = async function ({touser, templateId, page, miniprogramState, data}, secret) {
  const payload = {touser, template_id: templateId, page, miniprogram_state: miniprogramState, data}
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(secret)
    try {
      return await post('message/subscribe/send?access_token=' + encodeURIComponent(token), payload, '发送订阅消息')
    } catch (err) {
      if (![40001,40014,42001].includes(err.code)) throw err
      if (cachedToken === token) cachedToken = undefined
      if (attempt > 0) throw err
    }
  }
}

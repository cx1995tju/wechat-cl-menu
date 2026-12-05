async function api(action, payload = {}) {
  const {result} = await wx.cloud.callFunction({name:'kitchen',data:{...payload,action}})
  if (!result || !result.ok) throw new Error(result && result.message || '云端未返回结果')
  return result.data
}
function explain(err) {
  return err.message || err.errMsg || '请检查网络后重试'
}
function alert(title, content) {
  return wx.showModal({title,content,showCancel:false})
}
function dateToday() {
  const date = new Date()
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
module.exports = {api,explain,alert,dateToday}

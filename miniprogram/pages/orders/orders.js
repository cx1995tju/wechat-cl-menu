const {api,explain,alert} = require('../../utils/api')
function formatCreated(time) {
  if (!Number.isFinite(time)) return ''
  const date = new Date(time + 8 * 3600000)
  return date.toISOString().slice(0,19).replace('T',' ')
}
Page({
  data:{orders:[],all:false,more:false,loading:false,working:false,error:''},
  onLoad(query) {this.setData({all:query.all==='1'}); wx.setNavigationBarTitle({title:this.data.all?'厨房订单':'我的点单'})},
  onShow() {return this.load(false)},
  more() {return this.load(true)},
  async load(append) {
    if (this.data.loading) return
    this.setData({loading:true,error:''})
    try {
      const {orders} = await api('orders',{all:this.data.all,offset:append?this.data.orders.length:0})
      const cards = orders.map(order => ({...order,createdText:formatCreated(order.created)}))
      this.setData({orders:append?this.data.orders.concat(cards):cards,more:orders.length===20})
    } catch(err) {this.setData({error:explain(err)})}
    finally {this.setData({loading:false})}
  },
  async update(e) {
    if (this.data.working || this.data.loading) return
    this.setData({working:true})
    const {action,id,state} = e.currentTarget.dataset
    try {
      if (action === 'deleteOrder') {
        const order = this.data.orders.find(o => o._id === id)
        if (!this.data.all || !order) return
        const details = [order.who + ' · ' + order.date + ' ' + order.meal]
        if (order.createdText) details.push('下单时间 ' + order.createdText)
        details.push('删除后，厨房和点单人的订单列表都会移除这条记录，无法撤销。')
        const {confirm} = await wx.showModal({title:'删除这笔订单？',content:details.join('\n'),
          confirmText:'删除订单',confirmColor:'#aa3322'})
        if (!confirm) return
      }
      const result = await api(action,{id,state})
      if (action === 'deleteOrder') {
        this.setData({orders:this.data.orders.filter(o => o._id !== id)})
        wx.showToast({title:'订单已删除'})
      }
      if (action==='notify') await alert('邮件提醒',result.mail==='sent'?'邮件已发送。':result.mail==='pending'?'正在发送或等待上一次请求结束，请稍后刷新。':'发送失败，请检查厨房邮箱配置。')
      await this.load(false)
    } catch(err) {await alert('操作未完成',explain(err))}
    finally {this.setData({working:false})}
  }
})

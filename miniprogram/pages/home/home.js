const {api,explain,alert,dateToday} = require('../../utils/api')
const {categoryOf,listCategories} = require('../../utils/categories')
Page({
  data:{ready:false,member:false,admin:false,code:'',menu:[],visible:[],categories:[],category:'',total:0,selectedDishes:[],checkout:false,
    meals:['早餐','午餐','晚餐'],meal:'晚餐',mealIndex:2,date:dateToday(),today:dateToday(),who:'',note:'',busy:false,error:''},
  async onShow() {
    this.setData({today:dateToday(),error:''})
    try {
      const identity = await api('identity')
      this.setData({...identity,ready:true})
      if (!identity.member) {
        this.setData({checkout:false,menu:[],visible:[],selectedDishes:[],total:0})
        return
      }
      const {dishes} = await api('menu')
      const old = new Map(this.data.menu.map(d => [d.id,d.qty]))
      const menu = dishes.map(d => ({...d,category:categoryOf(d),qty:old.get(d.id)||0}))
      const categories = listCategories(menu)
      this.setData({categories,category:categories.includes(this.data.category)?this.data.category:'',
        who:this.data.who || wx.getStorageSync('family-name') || ''})
      this.render(menu)
    } catch (err) { this.setData({error:explain(err),checkout:false}) }
  },
  render(menu) {
    this.setData({menu,visible:menu.filter(d => !this.data.category || d.category === this.data.category),
      selectedDishes:menu.filter(d => d.qty),checkout:this.data.checkout && menu.some(d => d.qty),
      total:menu.reduce((n,d) => n+d.qty,0)})
  },
  selectCategory(e) {
    this.setData({category:e.currentTarget.dataset.name || ''})
    this.render(this.data.menu)
    wx.createSelectorQuery().select('#catalog').boundingClientRect(rect => {
      if (rect && rect.top < 0) wx.pageScrollTo({selector:'#catalog',duration:150})
    }).exec()
  },

  openCheckout() {
    if (this.data.total) this.setData({checkout:true}, () => wx.pageScrollTo({scrollTop:0,duration:0}))
  },
  backToMenu() {
    if (!this.data.busy) this.setData({checkout:false})
  },
  quantity(e) {
    if (this.data.busy) return
    const {id,step} = e.currentTarget.dataset
    this.render(this.data.menu.map(d => d.id===id ? {...d,qty:Math.min(20,Math.max(0,d.qty+Number(step)))} : d))
  },
  input(e) {this.setData({[e.currentTarget.dataset.field]:e.detail.value})},
  meal(e) {this.setData({mealIndex:Number(e.detail.value),meal:this.data.meals[Number(e.detail.value)]})},
  kitchen() {wx.navigateTo({url:'/pages/kitchen/kitchen'})},
  orders() {wx.navigateTo({url:'/pages/orders/orders'})},
  copyId() {wx.setClipboardData({data:this.data.openid})},
  async join() {
    if (this.data.busy) return
    this.setData({busy:true})
    try {await api('join',{code:this.data.code}); await this.onShow()}
    catch (err) {await alert('加入失败',explain(err))}
    finally {this.setData({busy:false})}
  },
  async submit() {
    if (this.data.busy) return
    if (!this.data.who.trim()) return alert('填一下称呼','方便家里知道是谁点的菜。')
    const {who,date,meal,note,menu} = this.data
    const items = menu.filter(d => d.qty).map(({id,qty}) => ({id,qty}))
    if (!items.length) return
    const payload = {who,date,meal,note,items}
    const signature = JSON.stringify(payload)
    const pending = wx.getStorageSync('pending-order')
    const token = pending && pending.signature === signature ? pending.token : Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
    wx.setStorageSync('pending-order',{signature,token})
    this.setData({busy:true})
    try {
      let receipt
      try {
        receipt = await api('place',{...payload,token,version:wx.getAccountInfoSync().miniProgram.envVersion})
      } catch (err) {
        // SMTP or a lost response may time out after the database commit.
        receipt = await api('receipt',{token})
        if (!receipt.id) throw err
      }
      wx.removeStorageSync('pending-order')
      wx.setStorageSync('family-name',who)
      this.setData({note:''})
      this.render(menu.map(d => ({...d,qty:0})))
      await alert('已点单',receipt.wechatSent?'订单已保存，微信已受理厨房提醒。':receipt.mail==='sent'?'订单已保存，已发送邮件提醒。':'订单已保存，可在「我的点单」中查看。')
    } catch (err) {await alert('点单结果未确认',explain(err)+'。可先到「我的点单」查看。')}
    finally {this.setData({busy:false})}
  }
})

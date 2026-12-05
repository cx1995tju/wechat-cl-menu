const {api,explain,alert} = require('../../utils/api')
const {categoryOf,listCategories} = require('../../utils/categories')
const {sampleText,preview} = require('../../utils/dish-import')
const blank = () => ({id:'',name:'',category:'家常菜',available:true,image:'',photo:''})
Page({
  data:{ready:false,error:'',dishes:[],members:[],editing:false,importing:false,importText:'',pendingCount:0,skipCount:0,importError:'',progress:'',categories:[],customCategory:false,form:blank(),name:'',code:'',busy:false},
  onShow() {return this.load()},
  async load() {
    try {
      const [menu,group] = await Promise.all([api('manageMenu'),api('members')])
      this.setData({dishes:menu.dishes.map(d => ({...d,category:categoryOf(d)})),categories:listCategories(menu.dishes,true),members:group.members,orderTemplateId:menu.orderTemplateId || '',ready:true,error:''})
    } catch(err) {this.setData({error:explain(err),ready:false})}
  },
  orders() {wx.navigateTo({url:'/pages/orders/orders?all=1'})},
  subscribe() {
    return this.act(async () => {
      const templateId = this.data.orderTemplateId
      if (!templateId) throw new Error('请先部署新版 kitchen 云函数。')
      const result = await wx.requestSubscribeMessage({tmplIds:[templateId]})
      const accepted = result[templateId] === 'accept'
      await alert('新订单微信提醒',accepted?'已订阅一次。家人下次点单时，微信会尝试发送服务通知。':'本次未获授权。可在小程序设置中检查订阅消息权限。')
    })
  },
  edit(e) {
    const dish = this.data.dishes.find(d => d.id===e.currentTarget.dataset.id)
    this.setData({editing:true,customCategory:false,form:{...blank(),...dish}})
    wx.pageScrollTo({scrollTop:0,duration:150})
  },
  openImport() {
    this.setData({importing:true,progress:''})
    this.updatePreview(this.data.importText)
  },
  closeImport() { if (!this.data.busy) this.setData({importing:false}) },
  sampleImport() { this.updatePreview(sampleText) },
  changeImport(e) { this.updatePreview(e.detail.value) },
  updatePreview(text) {
    const result = preview(text,this.data.dishes)
    this.setData({importText:text,pendingCount:result.items ? result.items.length : 0,
      skipCount:result.skipped || 0,importError:result.error || ''})
  },
  runImport() {
    return this.act(async () => {
      const {items,skipped,error} = preview(this.data.importText,this.data.dishes)
      if (error || !items.length) return
      const confirmation = await wx.showModal({title:'导入菜品',content:'将添加并上架 ' + items.length + ' 道菜，跳过 ' + skipped + ' 行同名菜。'})
      if (!confirmation.confirm) return
      let added = 0
      try {
        for (let offset = 0; offset < items.length; offset += 5) {
          this.setData({progress:'正在导入 ' + (offset + 1) + '–' + Math.min(offset + 5,items.length) + ' / ' + items.length})
          const result = await api('importDishes',{items:items.slice(offset,offset + 5)})
          added += result.added
        }
      } catch (err) {
        throw new Error(explain(err) + '。可用同一份清单重试，已入库的菜会自动跳过。')
      } finally {
        await this.load()
        this.updatePreview(this.data.importText)
        this.setData({progress:''})
      }
      this.setData({importing:false,importText:''})
      await alert('导入完成','新增 ' + added + ' 道，跳过 ' + (items.length - added + skipped) + ' 行同名菜。')
    })
  },
  close() {this.setData({editing:false,form:blank()})},
  input(e) {this.setData({['form.'+e.currentTarget.dataset.field]:e.detail.value})},
  chooseCategory(e) {
    const name = e.currentTarget.dataset.name
    this.setData({customCategory:!name,'form.category':name || ''})
  },
  toggle(e) {this.setData({'form.available':e.detail.value})},
  memberName(e) {this.setData({name:e.detail.value})},
  async photo() {
    if (this.data.busy) return
    this.setData({busy:true})
    try {
      const res = await wx.chooseMedia({count:1,mediaType:['image'],sizeType:['compressed'],sourceType:['album','camera']})
      const path = res.tempFiles[0].tempFilePath
      const info = await wx.getImageInfo({src:path})
      const ratio = Math.min(1,720/Math.max(info.width,info.height))
      const width = Math.max(1,Math.round(info.width*ratio)),height = Math.max(1,Math.round(info.height*ratio))
      const canvas = wx.createOffscreenCanvas({type:'2d',width,height})
      const img = canvas.createImage()
      await new Promise((resolve,reject) => {img.onload=resolve;img.onerror=reject;img.src=path})
      const ctx = canvas.getContext('2d')
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,width,height)
      ctx.drawImage(img,0,0,width,height)
      let data = canvas.toDataURL('image/jpeg',0.76).split(',')[1]
      if (data && data.length > 230000) {
        canvas.width = Math.max(1,Math.floor(width/2))
        canvas.height = Math.max(1,Math.floor(height/2))
        ctx.fillStyle='#fff'
        ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(img,0,0,canvas.width,canvas.height)
        data = canvas.toDataURL('image/jpeg',0.65).split(',')[1]
      }
      if (!data || data.length>230000) throw new Error('图片太大，请换一张照片')
      this.setData({'form.image':path,'form.photo':data})
    } catch(err) {if (!String(err.errMsg).includes('cancel')) await alert('无法读取图片',explain(err))}
    finally {this.setData({busy:false})}
  },
  async act(task) {
    if (this.data.busy) return
    this.setData({busy:true})
    try {await task()}
    catch(err) {await alert('操作未完成',explain(err))}
    finally {this.setData({busy:false})}
  },
  save() {
    return this.act(async () => {
      const {id,name,category,available,photo} = this.data.form
      if (!name.trim()) throw new Error('请填写菜名')
      if (!category.trim()) throw new Error('请选择分类，或填写新分类名称')
      await api('saveDish',{id,name,category,available,photo})
      this.close()
      await this.load()
    })
  },
  invite() {
    return this.act(async () => {
      const {code} = await api('invite',{name:this.data.name})
      this.setData({code,name:''})
    })
  },
  copy() {wx.setClipboardData({data:this.data.code})},
  remove(e) {
    return this.act(async () => {
      const {id,name} = e.currentTarget.dataset
      const result = await wx.showModal({title:'移除成员',content:'移除 '+name+' 的点菜权限？'})
      if (!result.confirm) return
      await api('remove',{id})
      await this.load()
    })
  }
})

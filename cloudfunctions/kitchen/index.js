// The SDK reads the region during startup. This project's environment is in Shanghai.
if (!process.env.TENCENTCLOUD_REGION) {
  process.env.TENCENTCLOUD_REGION = process.env.SCF_REGION || 'ap-shanghai'
}
// The CloudBase SDK reads its credential from the process environment at startup.
if (!process.env.CLOUDBASE_APIKEY && process.env.KITCHEN_API_KEY) {
  process.env.CLOUDBASE_APIKEY = process.env.KITCHEN_API_KEY
}
const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const nodemailer = require('nodemailer')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const orderTemplateId = 'EXE18RqFzUgYrdJnYJTuAZ6v8dVVQaXhAB5mGn70KCY'

class InputError extends Error {}
function check(condition, message) {
  if (!condition) throw new InputError(message)
}
function field(value, max, required = true) {
  check(typeof value === 'string' && value.trim().length <= max && (!required || value.trim()), '请检查填写内容和长度')
  return value.trim()
}
function docId(value) {
  check(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value), '记录编号无效')
  return value
}
const digest = value => crypto.createHash('sha256').update(value).digest('hex').slice(0, 32)
async function find(collection, id) {
  try {
    const result = await db.collection(collection).where({ _id: id }).limit(1).get()
    return result.data[0]
  } catch (err) {
    // An exact _id lookup in pgdoc can report a missing document instead of an empty list.
    const message = err.errMsg || err.message || ''
    if (err.code === 'DOCUMENT_NOT_FOUND' || /\bDocument not found\.?\s*$/i.test(message)) {
      return undefined
    }
    throw err
  }
}
function isOwner(id) {
  return id === process.env.ADMIN_OPENID
}

async function dishes(admin) {
  const result = []
  let after = ''
  for (;;) {
    const filter = admin ? {} : { available: true }
    if (after) filter._id = _.gt(after)
    const { data } = await db.collection('dishes').where(filter).orderBy('_id','asc').limit(60).get()
    result.push(...data)
    if (data.length < 60) break
    after = data[data.length - 1]._id
  }
  const ids = result.map(d => d.photo).filter(Boolean)
  const images = new Map()
  for (let i = 0; i < ids.length; i += 40) {
    const {fileList} = await cloud.getTempFileURL({fileList: ids.slice(i, i + 40)})
    fileList.forEach(file => images.set(file.fileID, file.tempFileURL))
  }
  return result.map(d => ({ id: d._id, name: d.name, category: d.category, available: d.available,
    hasPhoto: !!d.photo, image: images.get(d.photo) || '' }))
    .sort((a,b) => a.category.localeCompare(b.category,'zh') || a.name.localeCompare(b.name,'zh'))
}
async function saveDish(p) {
  const name = field(p.name,32), category = field(p.category,16)
  check(typeof p.available === 'boolean','请选择供应状态')
  const id = p.id ? docId(p.id) : crypto.randomBytes(12).toString('hex')
  const old = await find('dishes',id)
  check(!p.id || old,'菜品已不存在')
  const data = { name, category, available: p.available }
  if (p.photo) {
    check(typeof p.photo === 'string' && p.photo.length <= 700000,'图片太大，请换一张')
    const bytes = Buffer.from(p.photo,'base64')
    const jpeg = bytes[0] === 255 && bytes[1] === 216
    const png = bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
    check(jpeg || png,'请上传 JPEG 或 PNG 照片')
    const file = await cloud.uploadFile({cloudPath: 'dishes/' + crypto.randomBytes(16).toString('hex') + (jpeg ? '.jpg' : '.png'), fileContent: bytes})
    data.photo = file.fileID
  }
  if (old) await db.collection('dishes').doc(id).update({data})
  else await db.collection('dishes').add({data: {_id:id,...data}})
  if (data.photo && old && old.photo) {
    await cloud.deleteFile({fileList:[old.photo]}).catch(() => console.warn('旧图清理失败'))
  }
  return {}
}
// A stable insert ID makes concurrent imports and retries safe. If a dish was
// renamed, walk past its occupied ID without changing the existing record.
async function importDish({name,category}) {
  const collection = db.collection('dishes')
  const {data} = await collection.where({name}).limit(1).get()
  if (data.length) return false
  for (let slot = 0; ; slot++) {
    const id = digest(JSON.stringify(['import',name,slot]))
    try {
      await collection.add({data:{_id:id,name,category,available:true}})
      return true
    } catch (err) {
      const existing = await find('dishes',id)
      if (!existing) throw err
      if (existing.name === name) return false
    }
  }
}
async function importDishes(items) {
  check(Array.isArray(items) && items.length > 0 && items.length <= 5,'每批最多处理 5 道菜')
  const validated = items.map(d => ({name:field(d && d.name,32),category:field(d && d.category,16)}))
  const results = await Promise.allSettled(validated.map(importDish))
  const failure = results.find(r => r.status === 'rejected')
  if (failure) throw failure.reason
  return {added:results.filter(r => r.value).length}
}

async function place(id, p) {
  const key = digest(id + '/' + docId(p.token))
  const existing = await find('orders',key)
  if (existing) return {id:key}
  const who = field(p.who,16), note = field(p.note,120,false)
  const date = field(p.date,10)
  check(/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10) === date && date >= new Date(Date.now()+8*3600000).toISOString().slice(0,10),'请选择今天或以后的用餐日期')
  check(['早餐','午餐','晚餐'].includes(p.meal),'请选择餐次')
  check(Array.isArray(p.items) && p.items.length >= 1 && p.items.length <= 30,'请选择 1 至 30 种菜')
  const ids = p.items.map(i => docId(i && i.id))
  check(new Set(ids).size === ids.length,'菜品重复')
  const {data} = await db.collection('dishes').where({_id:_.in(ids),available:true}).limit(30).get()
  const items = p.items.map(i => {
    const dish = data.find(d => d._id === i.id)
    check(dish,'有菜品已下架，请刷新菜单')
    check(Number.isInteger(i.qty) && i.qty > 0 && i.qty <= 20,'每道菜可选 1 至 20 份')
    return {id:dish._id,name:dish.name,qty:i.qty}
  })
  try {
    await db.collection('orders').add({data:{_id:key,owner:id,who,note,date,meal:p.meal,items,
      created:Date.now(),state:'待接单',mail:'pending',lease:0}})
  } catch (err) {
    if (!(await find('orders',key))) throw err
    return {id:key}
  }
  return {id:key,newOrder:{who,date,meal:p.meal,items,note}}
}
async function sendOrderReminder(key, order, version) {
  if (!process.env.ADMIN_OPENID) return false
  const summary = order.meal + ' ' + order.items.map(i => i.name + '×' + i.qty).join('、')
  const shortText = value => Array.from(value.replace(/\s+/gu,' ').trim()).slice(0,20).join('')
  const contact = Array.from(order.who.replace(/[^\p{Script=Han}a-zA-Z·]/gu,'')).slice(0,10).join('') || '家人'
  const [year,month,day] = order.date.split('-')
  let status = 'accepted'
  let code = ''
  try {
    const message = {
      touser:process.env.ADMIN_OPENID, templateId:orderTemplateId,
      page:'pages/orders/orders?all=1',
      miniprogramState:version === 'release' ? 'formal' : version === 'develop' ? 'developer' : 'trial',
      data:{
        name7:{value:contact}, thing11:{value:shortText(summary)},
        time39:{value:year+'年'+Number(month)+'月'+Number(day)+'日 00:00~23:59'},
        thing4:{value:shortText(order.note) || '无备注'}
      }
    }
    const secret = process.env.KITCHEN_APP_SECRET || process.env.WX_APP_SECRET
    const result = secret
      ? await require('./wechat-message').send(message, secret)
      : await cloud.openapi.subscribeMessage.send(message)
    if ((result.errCode ?? result.errcode) !== 0) throw result
  } catch (err) {
    const rawCode = String(err.errCode || err.errcode || err.code || '')
    code = /^-?\d{1,10}$/.test(rawCode) ? rawCode : ''
    status = 'unconfirmed'
    console.warn('微信点单提醒未发送',key,rawCode,
      String(err.errMsg || err.message || '').slice(0,250))
  }
  try {
    await db.collection('orders').doc(key).update({data:{wechatStatus:status,wechatCode:code}})
  } catch {
    console.warn('微信提醒结果未写入订单',key,status,code)
  }
  return status === 'accepted'
}
async function notify(id, key) {
  const order = await find('orders',docId(key))
  check(order && (order.owner === id || isOwner(id)), '订单不存在')
  if (order.mail === 'sent') return {mail:'sent'}
  const now = Date.now()
  const orders = db.collection('orders')
  const claim = await orders.where({_id:key,mail:_.neq('sent'),lease:_.lt(now)}).update({data:{lease:now+90000}})
  if (!claim.stats.updated) return {mail:'pending'}
  let mail = 'failed'
  try {
    const {SMTP_USER,SMTP_PASS,MAIL_TO} = process.env
    if (SMTP_USER && SMTP_PASS && MAIL_TO) {
      const transport = nodemailer.createTransport({host:'smtp.qq.com',port:465,secure:true,
        auth:{user:SMTP_USER,pass:SMTP_PASS},connectionTimeout:5000,greetingTimeout:5000,socketTimeout:8000})
      await transport.sendMail({from:SMTP_USER,to:MAIL_TO,subject:'家里开饭 · '+ order.who +' 点了'+order.date+order.meal,
        text:[...order.items.map(i => i.name+' × '+i.qty), '备注：'+(order.note || '无')].join('\n')})
      mail = 'sent'
    }
  } catch { console.warn('订单邮件发送失败',key) }
  await orders.where({_id:key,lease:now+90000}).update({data:{mail,lease:0}})
  return {mail}
}
async function run(p,id) {
  const admin = isOwner(id)
  const member = admin || !!(await find('members',id))
  if (p.action === 'identity') return {admin,member,openid:id}
  if (p.action === 'join') {
    if (member) return {}
    const code = field(p.code,32).toUpperCase()
    const invitation = await find('invites',digest(code))
    check(invitation && invitation.until > Date.now(),'邀请口令无效或已过期')
    await db.runTransaction(async tx => {
      const ref = tx.collection('invites').doc(invitation._id)
      const {data} = await ref.get()
      check(!data.used && data.until > Date.now(),'邀请口令已用过或已过期')
      await ref.update({data:{used:true}})
      await tx.collection('members').doc(id).set({data:{name:invitation.name}})
    })
    return {}
  }
  check(member,'请先加入家庭')
  switch (p.action) {
    case 'menu': return {dishes:await dishes(false)}
    case 'place': {
      const order = await place(id,p)
      // Commit the order first. Delivery continues in the function if the phone closes.
      const [delivery, wechatSent] = await Promise.all([
        notify(id,order.id),
        order.newOrder ? sendOrderReminder(order.id,order.newOrder,p.version) : false
      ])
      return {id:order.id,...delivery,wechatSent}
    }
    case 'receipt': {
      const key = digest(id + '/' + docId(p.token))
      const order = await find('orders',key)
      return order ? { id:key, mail:order.mail, wechatSent:order.wechatStatus === 'accepted' } : {}
    }
    case 'notify': return notify(id,p.id)
    case 'orders': {
      const offset = p.offset || 0
      check(Number.isSafeInteger(offset) && offset>=0,'分页无效')
      check(!p.all || admin,'只有管理员可以查看')
      const q = db.collection('orders').where(p.all ? {} : {owner:id})
      const {data} = await q.orderBy('created','desc').skip(offset).limit(20).get()
      return {orders:data.map(({owner,lease,...o}) => o)}
    }
  }
  check(admin,'需要厨房管理员权限')
  switch (p.action) {
    case 'manageMenu': return {dishes:await dishes(true),orderTemplateId}
    case 'saveDish': return saveDish(p)
    case 'importDishes': return importDishes(p.items)
    case 'invite': {
      const name = field(p.name,16), code = crypto.randomBytes(8).toString('hex').toUpperCase()
      await db.collection('invites').add({data:{_id:digest(code),name,until:Date.now()+86400000,used:false}})
      return {code}
    }
    case 'members': return {members:(await db.collection('members').limit(100).get()).data}
    case 'remove': await db.collection('members').doc(docId(p.id)).remove(); return {}
    case 'deleteOrder':
      await db.collection('orders').where({_id:docId(p.id)}).remove()
      return {}
    case 'advance': {
      const next = {'待接单':'已接单','已接单':'已完成'}[p.state]
      check(typeof next === 'string','状态无效')
      const {stats} = await db.collection('orders').where({_id:docId(p.id),state:p.state}).update({data:{state:next}})
      check(stats.updated,'订单已更新，请刷新')
      return {}
    }
    default: throw new InputError('未知操作')
  }
}
exports.main = async (event) => {
  try {
    const {OPENID} = cloud.getWXContext()
    check(OPENID,'请在微信小程序内打开')
    return {ok:true,data:await run(event,OPENID)}
  } catch (err) {
    if (!(err instanceof InputError)) {
      console.error('云端操作失败', event.action, err.errCode || err.code || err.name,
        String(err.errMsg || err.message || '').slice(0, 500))
    }
    return {ok:false,message:err instanceof InputError ? err.message : '云端操作失败，请检查云函数日志及集合配置后重试'}
  }
}

const example = {
  家常菜: '番茄炒蛋 青椒肉丝 鱼香肉丝 宫保鸡丁 回锅肉 红烧肉 京酱肉丝 糖醋里脊 木须肉 肉末豆腐 麻婆豆腐 可乐鸡翅 土豆烧牛腩 香菇滑鸡 黑椒牛柳 葱爆羊肉 蒜薹炒肉 农家小炒肉 粉蒸排骨 梅菜扣肉 虎皮鹌鹑蛋 肉末蒸蛋 豆豉蒸排骨 土豆炖鸡 萝卜烧肉',
  时蔬: '蒜蓉西兰花 清炒上海青 醋溜土豆丝 干煸四季豆 手撕包菜 地三鲜 清炒藕片 香菇油菜 蚝油生菜 番茄烧茄子 蒜泥菠菜 凉拌黄瓜 清炒莴笋 干锅花菜 蒜蓉娃娃菜 青椒炒豆干 丝瓜炒毛豆 荷塘小炒 烤南瓜 清炒芦笋',
  鱼虾海鲜: '清蒸鲈鱼 红烧带鱼 葱油鳊鱼 酸菜鱼 番茄鱼片 香煎三文鱼 鲫鱼烧豆腐 蒜蓉粉丝虾 白灼虾 油焖大虾 滑蛋虾仁 芹菜炒鱿鱼 葱姜炒蛏子 豉汁蒸扇贝 辣炒花蛤',
  汤羹: '莲藕排骨汤 玉米胡萝卜排骨汤 紫菜蛋花汤 番茄鸡蛋汤 冬瓜丸子汤 海带豆腐汤 山药鸡汤 丝瓜虾皮汤 菌菇汤 罗宋汤 西湖牛肉羹 鲫鱼萝卜汤 裙带菜虾滑汤 南瓜浓汤 酸辣汤',
  主食: '扬州炒饭 葱油拌面 香菇鸡肉焖饭 牛肉汤面 番茄鸡蛋面 虾仁炒饭 白菜猪肉水饺 韭菜鸡蛋饺 鲜肉小馄饨 葱花饼 小米粥 皮蛋瘦肉粥 肉丝炒面 香肠煲仔饭 玉米窝窝头',
  甜点饮品: '冰糖雪梨 红豆沙 绿豆汤 酒酿小圆子 双皮奶 芒果西米露 桂花糯米藕 银耳百合羹 红枣豆浆 柠檬红茶'
}

const sampleText = Object.entries(example).flatMap(([category, names]) =>
  names.split(' ').map(name => category + '，' + name)).join('\n')

function preview(text, dishes) {
  const names = new Set(dishes.map(d => d.name.trim()))
  const items = []
  let skipped = 0
  for (const [index, raw] of text.split('\n').entries()) {
    if (!raw.trim()) continue
    const fields = raw.trim().split(/[,，\t]/).map(s => s.trim())
    const [category, name] = fields
    if (fields.length !== 2 || !category || category.length > 16 || !name || name.length > 32) {
      return {error:'第 ' + (index + 1) + ' 行请填「分类，菜名」，分类最多 16 字，菜名最多 32 字。'}
    }
    if (names.has(name)) { skipped++; continue }
    names.add(name)
    items.push({category,name})
  }
  return {items,skipped}
}

module.exports = {sampleText,preview}

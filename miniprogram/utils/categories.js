const defaults = ['家常菜', '时蔬', '鱼虾海鲜', '汤羹', '主食', '甜点饮品']

function categoryOf(dish) {
  return (dish.category || '').trim() || defaults[0]
}

function listCategories(dishes, includeEmpty = false) {
  const used = new Set(dishes.map(categoryOf))
  return [...defaults.filter(name => includeEmpty || used.has(name)), ...[...used].filter(name => !defaults.includes(name))]
}

module.exports = {categoryOf, listCategories}

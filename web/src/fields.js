// Forms keep every value as typed text, keyed by a path such as 'soilTest.p' or
// 'stageShare.1'. These two functions turn saved data into text and back.

const read = (data, path) => path.split('.').reduce((value, key) => value?.[key], data)

function write(target, path, value) {
  const keys = path.split('.')
  const last = keys.pop()
  let at = target
  keys.forEach((key, i) => {
    at[key] ??= /^\d+$/.test(keys[i + 1] ?? last) ? [] : {}
    at = at[key]
  })
  at[last] = value
}

const tidy = (x) => Number(x.toFixed(6)) // hides noise such as 28.999999999999996

export function toText(data, fields) {
  return Object.fromEntries(fields.map(({ path, percent }) => {
    const value = read(data, path)
    return [path, value == null ? '' : String(percent ? tidy(value * 100) : value)]
  }))
}

export function toData(text, fields) {
  const data = {}
  for (const { path, type = 'number', percent } of fields) {
    const typed = text[path].trim()
    let value = typed
    if (type === 'number') value = typed === '' ? null : percent ? tidy(Number(typed) / 100) : Number(typed)
    else if (type === 'date') value = typed || null
    write(data, path, value)
  }
  return data
}

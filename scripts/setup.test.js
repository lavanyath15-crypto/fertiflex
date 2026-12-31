import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { writeEnv } from './setup.js'

const newPath = () => join(mkdtempSync(join(tmpdir(), 'fertiflex-')), '.env')

test('writes every setting, with different random secrets each time', () => {
  const [a, b] = [newPath(), newPath()]
  expect(writeEnv(a)).toBe(true)
  writeEnv(b)
  const text = readFileSync(a, 'utf8')
  for (const name of ['MONGO_URL', 'FARMER_PASSWORD', 'DEVICE_KEY', 'SESSION_SECRET', 'PORT=4000']) expect(text).toContain(name)
  expect(text).not.toBe(readFileSync(b, 'utf8'))
})

test('never overwrites an existing file', () => {
  const path = newPath()
  writeEnv(path)
  const before = readFileSync(path, 'utf8')
  expect(writeEnv(path)).toBe(false)
  expect(readFileSync(path, 'utf8')).toBe(before)
})

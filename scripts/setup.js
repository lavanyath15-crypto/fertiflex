// Creates .env with random secrets. Run once: npm run setup
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const secret = (bytes) => randomBytes(bytes).toString('base64url')

export function writeEnv(path) {
  const text = [
    '# Fertiflex settings. Keep this file private.',
    'MONGO_URL=mongodb://127.0.0.1:27017/fertiflex',
    `FARMER_PASSWORD=${secret(9)}`,
    `DEVICE_KEY=${secret(24)}`,
    `SESSION_SECRET=${secret(32)}`,
    'PORT=4000',
    '',
  ].join('\n')
  try {
    writeFileSync(path, text, { flag: 'wx' }) // wx refuses to replace a file
    return true
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  console.log(writeEnv(path)
    ? 'Created .env. Your sign-in password is on the FARMER_PASSWORD line.'
    : '.env already exists, so nothing was changed.')
}

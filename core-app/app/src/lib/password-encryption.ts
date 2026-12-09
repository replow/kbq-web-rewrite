// Password encryption for login / security verification (rc.52
// web/src/features/auth/lib/password-encryption.ts behaviour contract):
//   GET /api/user/login/encryption-key -> { kid, public_key (SPKI PEM) }
//   short password  -> base64(RSA-OAEP-SHA256(password))
//   long password   -> "v2.<b64 RSA-OAEP(secret, label=password-v2)>.<b64 nonce>.<b64 AES-GCM(password, aad=password-v2:<kid>)>"
//   body fields     -> { password_encrypted, encryption_key_id }
// Only Web Crypto is used (no extra dependency). Browsers expose it in secure
// contexts only (HTTPS / localhost); elsewhere we fail honestly instead of
// silently sending the plaintext password.
import { api } from './api'

interface EncryptionKey { kid: string; public_key: string }
export interface EncryptedPassword { password_encrypted: string; encryption_key_id: string }

const TTL = 5 * 60_000
let cached: EncryptionKey | null = null
let cachedAt = 0

export function clearPasswordEncryptionCache() { cached = null; cachedAt = 0 }

async function getKey(): Promise<EncryptionKey> {
  if (cached && Date.now() - cachedAt < TTL) return cached
  const r = await api<EncryptionKey>('GET', '/api/user/login/encryption-key')
  const k = r.data
  if (!r.success || !k?.kid || !k.public_key) throw new Error('无法获取密码加密公钥')
  cached = k; cachedAt = Date.now()
  return k
}

const enc = (s: string) => new TextEncoder().encode(s)
function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}
function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s+/g, '')
  const bin = atob(body)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

export async function encryptPassword(password: string): Promise<EncryptedPassword> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('当前页面不是安全上下文（HTTPS），浏览器无法加密密码，请通过 HTTPS 访问后重试')
  try {
    const key = await getKey()
    const pub = await subtle.importKey('spki', pemToDer(key.public_key), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
    const plain = enc(password)
    const modBytes = ((pub.algorithm as RsaHashedKeyAlgorithm).modulusLength || 2048) / 8
    let ciphertext: string
    if (plain.byteLength > modBytes - 66) {
      const secret = crypto.getRandomValues(new Uint8Array(32))
      const nonce = crypto.getRandomValues(new Uint8Array(12))
      const aes = await subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt'])
      const [wrapped, sealed] = await Promise.all([
        subtle.encrypt({ name: 'RSA-OAEP', label: enc('password-v2') }, pub, secret),
        subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: enc(`password-v2:${key.kid}`) }, aes, plain),
      ])
      ciphertext = ['v2', b64(wrapped), b64(nonce), b64(sealed)].join('.')
    } else {
      ciphertext = b64(await subtle.encrypt({ name: 'RSA-OAEP' }, pub, plain))
    }
    return { password_encrypted: ciphertext, encryption_key_id: key.kid }
  } catch (e) {
    clearPasswordEncryptionCache()
    throw new Error(`密码加密失败：${(e as Error)?.message || '未知错误'}`)
  }
}

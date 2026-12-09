// WebAuthn helpers shared by Passkey registration (/security), Passkey login
// (/sign-in) and Passkey security verification.
// Contract (rc.52 web/src/lib/passkey.ts + features/auth/passkey/api.ts):
//   begin  -> { flow_token, expires_at, rp_ids?, options: { publicKey: {...base64url fields} } }
//   finish -> POST { flow_token, credential: <JSON built below> }
// Never call these in demo mode: demo must not touch a real authenticator.

export function base64UrlToBuffer(value?: string | null): ArrayBuffer {
  if (!value) return new ArrayBuffer(0)
  const pad = '='.repeat((4 - (value.length % 4)) % 4)
  const bin = atob((value + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const buf = new ArrayBuffer(bin.length)
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return buf
}

export function bufferToBase64Url(buffer?: ArrayBuffer | ArrayBufferLike | null): string {
  if (!buffer) return ''
  const bytes = new Uint8Array(buffer)
  let bin = ''
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isWebAuthnSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials
}

/** Error with a stable code; `cancelled` covers user dismissal / abort / timeout. */
export class WebAuthnError extends Error {
  code: 'unsupported' | 'cancelled' | 'invalid' | 'failed'
  constructor(message: string, code: WebAuthnError['code'] = 'failed') { super(message); this.code = code }
}

export interface PasskeyBeginPayload {
  flow_token?: string
  expires_at?: number
  rp_ids?: string[]
  options?: unknown
  publicKey?: unknown
  [k: string]: unknown
}

function pickOptions(payload: any): any {
  const src = payload?.options ?? payload
  const o = src?.publicKey ?? src?.PublicKey ?? src?.response ?? src?.Response
  if (!o) throw new WebAuthnError('无法解析服务器返回的 Passkey 参数', 'invalid')
  return o
}

export function toCreationOptions(payload: unknown): PublicKeyCredentialCreationOptions {
  const o = pickOptions(payload)
  const pk: any = { ...o, challenge: base64UrlToBuffer(o.challenge), user: { ...o.user, id: base64UrlToBuffer(o.user?.id) } }
  if (Array.isArray(o.excludeCredentials)) pk.excludeCredentials = o.excludeCredentials.map((c: any) => ({ ...c, id: base64UrlToBuffer(c.id) }))
  if (Array.isArray(o.attestationFormats) && o.attestationFormats.length === 0) delete pk.attestationFormats
  return pk
}

export function toRequestOptions(payload: unknown): PublicKeyCredentialRequestOptions {
  const o = pickOptions(payload)
  const pk: any = { ...o, challenge: base64UrlToBuffer(o.challenge) }
  if (Array.isArray(o.allowCredentials)) pk.allowCredentials = o.allowCredentials.map((c: any) => ({ ...c, id: base64UrlToBuffer(c.id) }))
  return pk
}

export function serializeRegistration(cred: PublicKeyCredential): Record<string, unknown> {
  const r = cred.response as AuthenticatorAttestationResponse & { getTransports?: () => string[] }
  return {
    id: cred.id, rawId: bufferToBase64Url(cred.rawId), type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment,
    response: {
      attestationObject: bufferToBase64Url(r.attestationObject),
      clientDataJSON: bufferToBase64Url(r.clientDataJSON),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : undefined,
    },
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
  }
}

export function serializeAssertion(cred: PublicKeyCredential): Record<string, unknown> {
  const r = cred.response as AuthenticatorAssertionResponse
  return {
    id: cred.id, rawId: bufferToBase64Url(cred.rawId), type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment,
    response: {
      authenticatorData: bufferToBase64Url(r.authenticatorData),
      clientDataJSON: bufferToBase64Url(r.clientDataJSON),
      signature: bufferToBase64Url(r.signature),
      userHandle: r.userHandle ? bufferToBase64Url(r.userHandle) : null,
    },
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
  }
}

function mapDomError(e: unknown): never {
  if (e instanceof WebAuthnError) throw e
  const name = (e as any)?.name
  if (name === 'NotAllowedError' || name === 'AbortError') throw new WebAuthnError('已取消或超时', 'cancelled')
  if (name === 'InvalidStateError') throw new WebAuthnError('该设备已注册过 Passkey', 'failed')
  if (name === 'SecurityError') throw new WebAuthnError('当前域名不允许使用 Passkey（需 HTTPS 且与 RP ID 匹配）', 'failed')
  throw new WebAuthnError((e as any)?.message || 'Passkey 操作失败', 'failed')
}

/** begin payload -> navigator.credentials.create -> JSON credential for /register/finish */
export async function createPasskey(begin: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  if (!isWebAuthnSupported()) throw new WebAuthnError('当前浏览器不支持 Passkey', 'unsupported')
  try {
    const cred = (await navigator.credentials.create({ publicKey: toCreationOptions(begin), signal })) as PublicKeyCredential | null
    if (!cred) throw new WebAuthnError('已取消', 'cancelled')
    return serializeRegistration(cred)
  } catch (e) { mapDomError(e) }
}

/** begin payload -> navigator.credentials.get -> JSON credential for /login/finish or /verify/finish */
export async function getPasskeyAssertion(begin: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  if (!isWebAuthnSupported()) throw new WebAuthnError('当前浏览器不支持 Passkey', 'unsupported')
  try {
    const cred = (await navigator.credentials.get({ publicKey: toRequestOptions(begin), signal })) as PublicKeyCredential | null
    if (!cred) throw new WebAuthnError('已取消', 'cancelled')
    return serializeAssertion(cred)
  } catch (e) { mapDomError(e) }
}

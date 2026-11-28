import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function createSecurity(secret) {
  const key = purpose => createHmac('sha256', secret).update(purpose).digest();
  const sign = (purpose, value) => createHmac('sha256', key(purpose)).update(value).digest('base64url');
  const pack = (purpose, data, ttlSeconds, issuedAt = Date.now()) => {
    const value = Buffer.from(JSON.stringify({ ...data, expires: issuedAt + ttlSeconds * 1000 })).toString('base64url');
    return `${value}.${sign(purpose, value)}`;
  };
  const unpack = (purpose, token) => {
    if (typeof token !== 'string' || token.length > 2048 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
    const [value, signature] = token.split('.');
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(purpose, value)))) return null;
    try {
      const data = JSON.parse(Buffer.from(value, 'base64url'));
      return data.expires > Date.now() ? data : null;
    } catch {
      return null;
    }
  };
  return { pack, unpack, sign, key };
}

export function createPayloadCodec(security, purpose) {
  const key = security.key(purpose);
  return {
    seal(context, data) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(context));
      const bytes = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64url');
    },
    open(context, payload) {
      const bytes = Buffer.from(payload, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]));
    },
  };
}

export function createRecordCodec(security) {
  const codec = createPayloadCodec(security, 'records-encryption');
  return {
    seal: (id, owner, data) => codec.seal(`${id}:${owner}`, data),
    reveal: (row, owner) => ({ id: row.id, createdAt: row.created_at, ...codec.open(`${row.id}:${owner}`, row.payload) }),
  };
}

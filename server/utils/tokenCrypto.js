import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1:';

function getEncryptionKey() {
  const configured = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (!configured) throw new Error('TOKEN_ENCRYPTION_KEY is required to protect GitHub access tokens.');
  if (/^[a-f0-9]{64}$/i.test(configured)) return Buffer.from(configured, 'hex');

  const decoded = Buffer.from(configured, 'base64');
  if (decoded.length === 32) return decoded;

  // Render-generated secrets are opaque strings; derive a fixed 256-bit AES key.
  return createHash('sha256').update(configured, 'utf8').digest();
}

export function encryptToken(token) {
  if (typeof token !== 'string' || !token) return token;
  if (token.startsWith(PREFIX)) return token;

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptToken(value) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return value;

  const parts = value.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Stored GitHub token has an unsupported encrypted format.');
  }

  const [, , ivText, tagText, encryptedText] = parts;
  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivText, 'base64'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

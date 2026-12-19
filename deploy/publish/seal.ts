// The package travels between the two publishing jobs as a workflow artifact, which anyone signed in
// to GitHub can download from a public repository. It holds the Kanzlei configuration and, in the test
// build, the payroll mapping: it is therefore one encrypted file.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { File } from './upload.ts';

const IV = 12;
const TAG = 16;

function keyOf(secret: string): Buffer {
  if (secret.length < 32) throw new Error('PAKET_SCHLUESSEL fehlt oder ist zu kurz.');
  return createHash('sha256').update(secret).digest();
}

export function seal(files: readonly File[], secret: string): Buffer {
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const plain = JSON.stringify(
    files.map((file) => [file.path, Buffer.from(file.content).toString('base64')]),
  );
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unseal(sealed: Buffer, secret: string): File[] {
  const key = keyOf(secret);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, IV));
    decipher.setAuthTag(sealed.subarray(IV, IV + TAG));
    const body = sealed.subarray(IV + TAG);
    const plain = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    return (JSON.parse(plain) as [string, string][]).map(([path, content]) => ({
      path,
      content: Buffer.from(content, 'base64'),
    }));
  } catch {
    throw new Error('Das Paket passt nicht zu PAKET_SCHLUESSEL oder wurde verändert.');
  }
}

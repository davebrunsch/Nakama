import crypto from 'node:crypto';

const KEY_LENGTH = 64;

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return resolve(false);
    const [salt, expectedHex] = parts;
    if (!salt || !expectedHex) return resolve(false);

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    crypto.scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== expectedBuf.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derivedKey, expectedBuf));
    });
  });
}

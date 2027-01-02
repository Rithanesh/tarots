export const ENC_PREFIX = 'enc:v1:'

export interface SecretCipher {
  readonly active: boolean
  encrypt(plain: string): string
  decrypt(stored: string): string
}

export const NOOP_CIPHER: SecretCipher = {
  active: false,
  encrypt: (plain) => plain,
  decrypt: (stored) => stored
}

interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

/** Wraps Electron safeStorage (macOS Keychain / Windows DPAPI). Gracefully keeps legacy plaintext readable until re-saved. */
export function createElectronCipher(safeStorage: SafeStorageLike): SecretCipher {
  const available = () => {
    try { return safeStorage.isEncryptionAvailable() } catch { return false }
  }
  return {
    get active() { return available() },
    encrypt(plain: string): string {
      if (!plain || plain.startsWith(ENC_PREFIX) || !available()) return plain
      return ENC_PREFIX + safeStorage.encryptString(plain).toString('base64')
    },
    decrypt(stored: string): string {
      if (!stored || !stored.startsWith(ENC_PREFIX)) return stored
      if (!available()) return ''
      try {
        return safeStorage.decryptString(Buffer.from(stored.slice(ENC_PREFIX.length), 'base64'))
      } catch {
        return ''
      }
    }
  }
}

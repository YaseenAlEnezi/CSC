// Placeholder for T2, which encrypts with safeStorage and writes to `file`.
// Until then nothing is remembered.
export function createSecrets() {
  return {
    canPersist: async () => false,
    getSecret: async () => null,
    saveSecret: async () => {},
    deleteSecrets: async () => {},
  }
}

/** Calls the main process. Resolves with the data or throws an error with `code`. */
export async function call(channel, payload) {
  const result = await window.csc.invoke(channel, payload)
  if (result.ok) return result.data
  throw Object.assign(new Error(result.error.message), { code: result.error.code })
}

/** Returns an unsubscribe function, ready to return from useEffect. */
export const subscribe = (channel, handler) => window.csc.on(channel, handler)

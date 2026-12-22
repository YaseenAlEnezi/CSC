/** Lets `size` tasks run at once. The rest wait their turn. */
export function createLimiter(size) {
  let active = 0
  const queue = []
  const next = () => {
    if (active >= size || queue.length === 0) return
    active += 1
    const { task, resolve, reject } = queue.shift()
    Promise.resolve()
      .then(task)
      .then(resolve, reject)
      .finally(() => {
        active -= 1
        next()
      })
  }
  return (task) =>
    new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject })
      next()
    })
}

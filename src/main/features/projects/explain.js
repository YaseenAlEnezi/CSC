// Turns the output of a failed step into one sentence that says what to do.

const CAUSES = [
  [/No space left on device|ENOSPC/, 'The server’s disk is full. Free some space, then deploy again.'],
  [
    /heap out of memory|(^|\n)Killed\b|exit code 137/i,
    'The server ran out of memory. Add swap, or stop something that uses a lot of memory.',
  ],
  [
    /Environment variable not found: (\w+)/,
    (name) => `${name} is missing. Add it to the .env file in the project folder on the server.`,
  ],
  [/P1000/, 'The database refused the user or password in DATABASE_URL.'],
  [/P1001/, 'The database cannot be reached. Check that it is running and that DATABASE_URL is right.'],
  [/P3009|P3018/, 'A Prisma migration failed earlier or now. Fix it with `prisma migrate resolve`, then deploy again.'],
  [
    /Could not read from remote repository|Authentication failed|could not read Username|Permission denied \(publickey\)/,
    'The server is not allowed to read the repository. Check its deploy key or access token.',
  ],
  [
    /Not possible to fast-forward|have diverged/,
    'The folder on the server has commits that the branch does not. Push or remove them on the server.',
  ],
  [
    /untracked working tree files would be overwritten/,
    'Files that git does not track on the server are in the way of the pull. Move them aside.',
  ],
  [
    /EACCES|Permission denied/,
    'Permission denied. Some files in the project may belong to another user, often root.',
  ],
  [/ERR_PNPM_UNSUPPORTED_ENGINE|EBADENGINE[^]*ERR|engine "node" is incompatible/, 'The project needs another version of Node.js.'],
  [/Missing script|ERR_PNPM_NO_SCRIPT/, 'package.json has no script with that name. Untick “Run the build script”.'],
]

/** Returns a sentence, or null when the output holds nothing that is recognised. */
export function explain(output) {
  // The checks of CSC say what is wrong themselves.
  const own = [...output.matchAll(/^csc: (.+)$/gm)].at(-1)
  if (own) return own[1].trim()
  for (const [pattern, message] of CAUSES) {
    const found = pattern.exec(output)
    if (found) return typeof message === 'function' ? message(found[1]) : message
  }
  return null
}

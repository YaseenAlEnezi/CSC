// Turns the decrypted Termius records into servers CSC can save. Each record is the
// JSON of one Termius entity. The entities are flat and link to each other by id, so
// a host is matched to its identity (username and password) and its key.
//
// Field names follow Termius's own storage: snake_case, `user_name` on a host,
// `private_key` on a key, and so on.

import { validateServer } from '../../../shared/servers.js'

const str = (value) => (typeof value === 'string' ? value : '')

/** Reads the JSON records and sorts them into the entity kinds we use. */
export function collectEntities(records) {
  const identitiesById = new Map()
  const identitiesByUser = new Map()
  const keysById = new Map()
  const groupsById = new Map()
  const hosts = []

  for (const record of records) {
    if (typeof record !== 'string' || !record.startsWith('{')) continue
    let entity
    try {
      entity = JSON.parse(record)
    } catch {
      continue
    }
    if (!entity || typeof entity !== 'object') continue

    // A host: it has an address and a user, and names its connection kind.
    if (entity.host && entity.user_name && entity.connection_type) {
      hosts.push(entity)
    }
    // An identity holds the username and, when saved, the password.
    if (entity.username !== undefined && entity.password !== undefined) {
      const id = entity.id ?? entity.local_id
      if (id) identitiesById.set(String(id), entity)
      const userKey = entity.username
      // Keep the one that actually carries a password over an empty duplicate.
      if (userKey && (!identitiesByUser.has(userKey) || entity.password)) {
        identitiesByUser.set(userKey, entity)
      }
    }
    // A key holds the private key material and a label.
    if (entity.private_key && (entity.id || entity.local_id)) {
      keysById.set(String(entity.id ?? entity.local_id), entity)
    }
    // A group holds a label and is marked as one. Used only for the folder name.
    if (entity.label && (entity.is_group || entity.group_type !== undefined)) {
      const id = entity.id ?? entity.local_id
      if (id) groupsById.set(String(id), entity)
    }
  }

  return { identitiesById, identitiesByUser, keysById, groupsById, hosts }
}

function findIdentity(host, entities) {
  for (const field of ['ssh_identity_id', 'identity_id', 'identity']) {
    const id = host[field]
    if (id && entities.identitiesById.has(String(id))) return entities.identitiesById.get(String(id))
  }
  // Fall back to a saved identity for the same username.
  return entities.identitiesByUser.get(host.user_name) ?? null
}

function findKey(host, identity, entities) {
  for (const source of [host, identity ?? {}]) {
    for (const field of ['ssh_key_id', 'key_id', 'ssh_key']) {
      const id = source[field]
      if (id && entities.keysById.has(String(id))) return entities.keysById.get(String(id))
    }
  }
  return null
}

function groupLabel(host, entities) {
  for (const field of ['group', 'parent_group', 'group_id', 'parent_group_id']) {
    const id = host[field]
    if (id && entities.groupsById.has(String(id))) {
      return str(entities.groupsById.get(String(id)).label).slice(0, 60)
    }
  }
  return ''
}

/**
 * Builds the list of servers to import. Each item is a validated server plus the
 * secrets to keep with it: `{ server, password, key }`, where `key` is
 * `{ label, privateKey, passphrase }` or null. Invalid or address-less hosts are
 * dropped and counted.
 *
 * @returns {{ items: Array<{ server: any, password: string, key: object|null }>, skipped: number }}
 */
export function buildImport(records) {
  const entities = collectEntities(records)
  const items = []
  let skipped = 0
  const seen = new Set()

  for (const host of entities.hosts) {
    const address = str(host.host)
    const key = `${str(host.title)}|${address}|${host.port}|${str(host.user_name)}`
    if (seen.has(key)) continue
    seen.add(key)

    const identity = findIdentity(host, entities)
    const sshKey = findKey(host, identity, entities)
    const password = str(identity?.password)
    const hasKey = Boolean(sshKey && str(sshKey.private_key))

    const { value, errors } = validateServer({
      name: str(host.title) || address,
      host: address,
      port: host.port ?? 22,
      username: str(host.user_name),
      // A key file is attached after the server is saved, so import as 'auto' here and
      // let CSC choose: the saved key or password both work under 'auto'.
      auth: 'auto',
      group: groupLabel(host, entities),
    })
    if (Object.keys(errors).length > 0) {
      skipped += 1
      continue
    }

    items.push({
      server: value,
      password,
      key: hasKey
        ? {
            label: str(sshKey.label) || value.name,
            privateKey: str(sshKey.private_key),
            passphrase: str(sshKey.passphrase),
          }
        : null,
    })
  }

  return { items, skipped }
}

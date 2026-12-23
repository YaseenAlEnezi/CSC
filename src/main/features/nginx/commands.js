// Sites in the Debian and Ubuntu layout. Every change is tested with `nginx -t`
// before a reload, and undone when the test fails.
import { quote } from '../../ssh/quote.js'

export const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/

/** Exit codes of the scripts below. */
export const EXIT = Object.freeze({ invalid: 3, exists: 4, missing: 5, changed: 6, reload: 7, layout: 8 })

const setup = (root, name) => `root=${quote(root)}
command -v nginx >/dev/null 2>&1 || exit 127
[ -d "$root/sites-available" ] && [ -d "$root/sites-enabled" ] || exit ${EXIT.layout}
${name === undefined ? '' : `site="$root/sites-available/"${quote(name)}\n`}`

// Links in sites-enabled can have another name than the file they point to.
const linksTo = `links() {
  for l in "$root"/sites-enabled/*; do
    [ -L "$l" ] && [ "$(readlink -f -- "$l")" = "$(readlink -f -- "$1")" ] && printf '%s\\n' "$l"
  done
  return 0
}
enabled() { [ -n "$(links "$1")" ]; }
`

const reload = `systemctl reload nginx || nginx -s reload || exit ${EXIT.reload}`

export const list = (root) => `${setup(root)}${linksTo}
for f in "$root"/sites-available/*; do
  [ -f "$f" ] || continue
  if enabled "$f"; then state=on; else state=off; fi
  printf '%s %s\\n' "$state" "\${f##*/}"
done`

export const read = (root, name) => `${setup(root, name)}[ -f "$site" ] || exit ${EXIT.missing}
cat -- "$site"`

/**
 * Takes the new content on standard input. `hash` is the SHA-256 of the content
 * that was opened, or null for a new site.
 */
export const write = (root, name, { hash, enable }) => `${setup(root, name)}${linksTo}
new=$(mktemp) || exit 1
old=
link=
restore() {
  [ -n "$link" ] && rm -f -- "$link"
  if [ -n "$old" ]; then cat -- "$old" > "$site"; else rm -f -- "$site"; fi
}
tidy() { rm -f -- "$new" $old; }
trap tidy EXIT
cat > "$new" || exit 1
${
  hash === null
    ? `[ -e "$site" ] || [ -L "$site" ] && exit ${EXIT.exists}`
    : `[ -f "$site" ] || exit ${EXIT.missing}
[ "$(sha256sum < "$site" | cut -d ' ' -f 1)" = ${quote(hash)} ] || exit ${EXIT.changed}
old=$(mktemp) || exit 1
cat -- "$site" > "$old" || exit 1`
}
trap 'restore; exit 1' HUP INT TERM
cat -- "$new" > "$site" || { restore; exit 1; }
${hash === null ? 'chmod 644 -- "$site"' : ''}
active=
enabled "$site" && active=yes
# nginx only tests enabled sites, so a disabled one is enabled for the test.
if [ -z "$active" ]; then
  link="$root/sites-enabled/"${quote(name)}
  if [ -e "$link" ] || [ -L "$link" ]; then link=; restore; exit ${EXIT.exists}; fi
  ln -s -- "$site" "$link" || { restore; exit 1; }
fi
if ! nginx -t; then restore; exit ${EXIT.invalid}; fi
trap - HUP INT TERM
${enable ? 'active=yes' : '[ -z "$active" ] && rm -f -- "$link"'}
if [ -n "$active" ]; then ${reload}; fi`

export const enable = (root, name) => `${setup(root, name)}${linksTo}
[ -f "$site" ] || exit ${EXIT.missing}
enabled "$site" && exit 0
link="$root/sites-enabled/"${quote(name)}
if [ -e "$link" ] || [ -L "$link" ]; then exit ${EXIT.exists}; fi
ln -s -- "$site" "$link" || exit 1
if ! nginx -t; then rm -f -- "$link"; exit ${EXIT.invalid}; fi
${reload}`

/** Removes links only: the file in sites-available stays. */
export const disable = (root, name) => `${setup(root, name)}${linksTo}
[ -f "$site" ] || exit ${EXIT.missing}
gone=$(links "$site")
[ -n "$gone" ] || exit 0
printf '%s\\n' "$gone" | while IFS= read -r l; do rm -f -- "$l"; done
if ! nginx -t; then
  printf '%s\\n' "$gone" | while IFS= read -r l; do ln -s -- "$site" "$l"; done
  exit ${EXIT.invalid}
fi
${reload}`

/** A reverse proxy to a project, following vps-pilot's site. */
export const proxySite = ({ domain, port }) => `server {
    listen 80;
    server_name ${domain};

    location / {
        proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
`

/** A folder of files served as they are: a landing page, or the build of a React or Vue app. */
export const staticSite = ({ domain, folder, spa }) => `server {
    listen 80;
    server_name ${domain};
    root ${/[\s#]/.test(folder) ? `"${folder}"` : folder};
    index index.html index.htm;

    location / {
        try_files $uri $uri/ ${spa ? '/index.html' : '=404'};
    }

    # Hides .git, .env and the like. .well-known stays open for HTTPS certificates.
    location ~ /\\.(?!well-known) {
        deny all;
    }
}
`

/** Says what would stop Nginx from serving the folder. `nginx -t` does not look. */
export const checkFolder = (folder) => `[ -d ${quote(folder)} ] || { echo folder; exit 0; }
[ -f ${quote(folder)}/index.html ] || [ -f ${quote(folder)}/index.htm ] || echo index`

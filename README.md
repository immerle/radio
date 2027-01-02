# immerle radio

The internet radio stations of [Immerle](https://immerle.com), the self-hosted
music server, and their directory, with one page per station:
**[radio.immerle.com](https://radio.immerle.com)**.

## Add or fix a station

Use [the form](https://radio.immerle.com/contribute). You sign in with GitHub,
and your suggestion becomes a pull request here, with a commit under your name.
Nothing is merged without a maintainer.

You can also open the pull request yourself. A station is one file, with its
logo next to it:

```
stations/fr/nrj.json    country (ISO 3166-1 alpha-2, or "int") / slug
stations/fr/nrj.webp    WebP, PNG or JPEG, 64 to 512 pixels, 150 kB at most
```

```json
{
  "name": "NRJ",
  "streamUrl": "https://...",
  "homepageUrl": "https://www.nrj.fr/",
  "genres": ["hits"]
}
```

Everything but `name` and `streamUrl` is optional ([the list of genres](shared/station.ts)).

What the page of a station tells comes from more optional fields, all in plain
text and checked by the same rules:

| Field | Value |
| --- | --- |
| `description` | `{ "en": "...", "fr": "..." }`, by ISO 639-1 code, up to 12 languages, 600 characters each |
| `type` | `broadcast` (FM, AM, DAB+), `webchannel` (online channel of a broadcast station) or `web` (online only) |
| `city`, `owner` | text |
| `languages` | up to 3 ISO 639-1 codes: `["fr"]` |
| `founded` | year |
| `frequencies` | `["100.3 FM Paris", "9A DAB+ Paris", "1026 AM"]` |
| `wikidata` | item: `"Q1961361"` |
| `wikipedia` | `{ "en": "https://en.wikipedia.org/wiki/...", "fr": "..." }`, by language too |
| `social` | `https` links to the station's own accounts |
| `sources` | `https` links that support the facts |

A page shows the description in its own language, else in English, else in any
other. Leave out what you cannot verify. Write descriptions in your own words: the text
of Wikipedia and of the stations' sites is not free to copy here.

Many stations come from [Radio Browser](https://www.radio-browser.info), a
community database: their `sources` link to their entry there.

`order` places a station before the others of its country, and is up to the
maintainers. `npm run validate` checks everything, with nothing to install.

**Never rename a file**: the station id is `builtin:<slug>`, and Immerle servers
attach the likes of their users to it.

## Data

Anyone may use `https://radio.immerle.com/v1/`:

- `search` finds stations, 48 at a time. Immerle servers use it, so that they only
  fetch what they show. Its parameters are all optional: `q` (words of a name, a
  country, a genre or a language), `country`, `genre`, `language` and `offset`
  (the `next` of the page before, `null` on the last one). The first page also has
  the `total`, and how many stations each genre and language would give. The most
  popular stations come first, from the votes and plays of
  [Radio Browser](https://www.radio-browser.info) (`npm run popularity`).
- `countries.json` has the number of stations per country.
- `stations/<slug>.json` has everything about one station.
- `stations.json` is the whole list:

```json
{
  "version": 1,
  "stations": [
    {
      "id": "builtin:nrj",
      "name": "NRJ",
      "streamUrl": "https://...",
      "homepageUrl": "https://www.nrj.fr/",
      "country": "fr",
      "genres": [],
      "languages": ["fr"],
      "cover": "covers/nrj.1ce5f0b5fc.webp"
    }
  ]
}
```

`cover` is relative to `stations.json`, and changes when the image does.
`coverBackground` is `light` when the logo needs a light background. Fields
may be added to `/v1/`, but none changes or goes away.

## How it works

One Cloudflare Worker. The files of `stations/` are the only source.

- `scripts/build-site.ts` checks `stations/` and writes the site as plain HTML
  files, from the templates in `pages/`: one page per station, country and genre,
  in each language (English at the root, `/fr/`, `/es/`, `/de/`, `/it/`, `/pt/`),
  with the sitemap and the `/v1/` data.
  `npm run check-site` then checks links, hreflang, JSON-LD and the sitemap.
- `pages/lang/` holds the texts of the site, one file per language, with its flag.
  To add a language, copy `en.ts`, translate it, and list it in `index.ts`:
  `npm run typecheck` tells what is missing.
- `scripts/looks.ts` works out the main color of each logo at build time, for its
  tile and its halo.
- `web/` holds the styles and the scripts: search, player and form. Pages can be
  read without them. hls.js is only loaded by the browsers that cannot play HLS.
- `worker/` answers `/api/*`: GitHub sign-in, and the pull requests.
- `shared/station.ts` holds the rules, used by the form, the Worker and the CI.

The Worker is a public way to write to this repository, so:

- Signing in only gives the identity. The user token is dropped at once, and a
  signed cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, 7 days) keeps the GitHub
  id and login.
- Writes use a GitHub App token limited to this repository, and only create
  `contrib/*` branches. The paths are built from checked values only.
- Submissions need the site's own `Origin`, and are limited to 5 a minute and 20
  open pull requests per user, and 100 open pull requests in total.
- The Worker never fetches an address given by a user.

- `/v1/search` asks a D1 database, which only holds a copy. The build cuts the
  list into 64 files in `dist/catalogue/`, and every five minutes the cron of the
  Worker loads the ones that changed.

## Develop

Node 22.18 or later.

```bash
npm ci
npm test
npm run typecheck
npm run dev        # http://localhost:8788
```

Without the secrets below, everything works but contributing. To try it, put
them in `.dev.vars` with those of a GitHub App of your own.

## Set it up

### 1. GitHub App

Create it from the organization: **Settings > Developer settings > GitHub Apps >
New GitHub App** (<https://github.com/organizations/immerle/settings/apps/new>).

| Setting | Value |
| --- | --- |
| GitHub App name | `immerle radio` (any free name) |
| Homepage URL | `https://radio.immerle.com` |
| Callback URL | `https://radio.immerle.com/api/auth/callback` |
| Expire user authorization tokens | checked |
| Request user authorization (OAuth) during installation | unchecked |
| Enable Device Flow | unchecked |
| Webhook > Active | unchecked |
| Repository permissions > Contents | Read and write |
| Repository permissions > Pull requests | Read and write |
| Repository permissions > Metadata | Read-only (set by GitHub) |
| Organization and account permissions | none |
| Where can this GitHub App be installed? | Only on this account |

Then, on the page of the app:

1. Note the **Client ID** (it starts with `Iv`; this is not the App ID).
2. **Generate a new client secret** and copy it.
3. **Generate a private key**: a `.pem` file is downloaded.
4. **Install App > immerle > Only select repositories > radio**.

People from outside the organization can sign in even though the app is only
installed on it.

### 2. Protect `main`

The app can write contents, so `main` must not accept direct pushes. In
**Settings > Rules > Rulesets > New branch ruleset**, target the default branch,
leave the bypass list without the app, and enable:

- **Restrict deletions** and **Block force pushes**;
- **Require a pull request before merging**;
- **Require status checks to pass**: `check`, with **Require branches to be up to
  date** (two pull requests could otherwise add the same stream).

In **Settings > General**, also enable **Automatically delete head branches**.

### 3. First deploy and secrets

`immerle.com` must be a zone of the Cloudflare account.

```bash
npm ci
npx wrangler login
npm run deploy
```

This creates the Worker `immerle-radio`, and `radio.immerle.com` with its DNS
record and certificate (see `routes` in `wrangler.jsonc`). A DNS record that
already has this name must be removed first. The list is then online, and the
form says that suggestions are not open yet, as long as the secrets are missing or
the app is not installed on the repository. Open them with:

```bash
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put GITHUB_APP_PRIVATE_KEY < the-app.private-key.pem
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
```

Then delete the `.pem` file. Changing `SESSION_SECRET` signs everyone out.

The search needs its database, created once. Put its id in `wrangler.jsonc`:

```sh
npx wrangler d1 create immerle-radio
npx wrangler d1 migrations apply immerle-radio --remote
```

Run the second command again **before** merging a change that adds a migration.

### 4. Deploy on merge

Cloudflare builds and deploys each push to `main` (Workers Builds). In the
settings of the Worker, under **Build**, connect this repository with:

- build command: `(git fetch --unshallow || true) && npm test && npm run build && npm run check-site`
- deploy command: `npx wrangler deploy`
- builds of other branches: off, as the CI already checks the pull requests

The whole history is needed: the pages show when each station last changed.

### Block someone

Add their numeric GitHub id (`gh api users/<login> --jq .id`) to a
`BLOCKED_USER_IDS` variable, comma-separated, in `vars` of `wrangler.jsonc`.

## License

[AGPL-3.0](LICENSE). Station names and logos belong to their owners.

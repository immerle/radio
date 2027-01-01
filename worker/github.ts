// The GitHub side: identity of the contributor (OAuth, no scope) and writes to
// the repository (installation token of the GitHub App).

export interface GitHubConfig {
  apiUrl: string;
  webUrl: string;
  repo: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
}

export interface User {
  id: number;
  login: string;
}

export interface TreeEntry {
  path: string;
  mode: '100644';
  type: 'blob';
  /** null removes the file. */
  sha?: string | null;
  content?: string;
}

export interface Pull {
  number: number;
  html_url: string;
  title: string;
  state: 'open' | 'closed';
  merged_at: string | null;
  created_at: string;
  /** No repository when the fork it came from is gone. */
  head: { ref: string; repo: { full_name: string } | null };
}

/** A commit, and what its pull request says. */
export interface Change {
  parent: string;
  branch: string;
  entries: TreeEntry[];
  title: string;
  body: string;
  author: User;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(what: string, status: number) {
    super(`GitHub: ${what} answered ${status}`);
    this.status = status;
  }
}

/** The GitHub App is not installed on the repository (yet, or any more). */
export class NotInstalledError extends Error {}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

/** Imports the key as GitHub hands it out (PKCS#1), or already in PKCS#8. */
async function importKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  let der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  if (pem.includes('BEGIN RSA PRIVATE KEY')) {
    // WebCrypto only reads PKCS#8, which is a small header around PKCS#1.
    const len = (n: number) => [0x82, n >> 8, n & 0xff];
    const algorithm = [0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
    const key = [0x04, ...len(der.length)];
    der = Uint8Array.from([0x30, ...len(algorithm.length + key.length + der.length), ...algorithm, ...key, ...der]);
  }
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

let installation: { token: string; expires: number; key: string } | undefined;
/** When and where the app was last seen missing, so as not to ask on each visit. */
let missing: { until: number; key: string } | undefined;

export class GitHub {
  readonly config: GitHubConfig;
  constructor(config: GitHubConfig) {
    this.config = config;
  }

  private async request<T>(what: string, url: string, token: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'immerle-radio',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new GitHubError(what, res.status);
    }
    return res.status === 204 ? (undefined as T) : res.json<T>();
  }

  authorizeUrl(redirectUri: string, state: string): string {
    const q = new URLSearchParams({ client_id: this.config.clientId, redirect_uri: redirectUri, state });
    return `${this.config.webUrl}/login/oauth/authorize?${q}`;
  }

  /** Trades the OAuth code for the identity; the user token is dropped right here. */
  async identify(code: string, redirectUri: string): Promise<User> {
    const res = await fetch(`${this.config.webUrl}/login/oauth/access_token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'immerle-radio' },
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const { access_token: token } = res.ok ? await res.json<{ access_token?: string }>() : {};
    if (!token) throw new GitHubError('code exchange', res.status);
    const user = await this.request<User>('user', `${this.config.apiUrl}/user`, token);
    if (!Number.isSafeInteger(user.id) || !/^[A-Za-z0-9_-]{1,64}$/.test(user.login)) throw new GitHubError('user', res.status);
    return { id: user.id, login: user.login };
  }

  /** A token limited to this one repository and the two permissions it needs. */
  private async installationToken(): Promise<string> {
    const key = `${this.config.apiUrl} ${this.config.repo}`;
    if (installation?.key === key && installation.expires > Date.now() + 60_000) return installation.token;
    if (missing?.key === key && missing.until > Date.now()) throw new NotInstalledError();
    const now = Math.floor(Date.now() / 1000);
    const text = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));
    const payload = `${text({ alg: 'RS256', typ: 'JWT' })}.${text({ iat: now - 60, exp: now + 540, iss: this.config.clientId })}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importKey(this.config.privateKey), new TextEncoder().encode(payload));
    const jwt = `${payload}.${b64url(new Uint8Array(signature))}`;
    const { id } = await this.request<{ id: number }>('installation', `${this.config.apiUrl}/repos/${this.config.repo}/installation`, jwt).catch((e) => {
      if (!(e instanceof GitHubError) || e.status !== 404) throw e;
      missing = { until: Date.now() + 60_000, key };
      throw new NotInstalledError();
    });
    const created = await this.request<{ token: string; expires_at: string }>(
      'installation token',
      `${this.config.apiUrl}/app/installations/${id}/access_tokens`,
      jwt,
      'POST',
      { repositories: [this.config.repo.split('/')[1]], permissions: { contents: 'write', pull_requests: 'write' } },
    );
    installation = { token: created.token, expires: Date.parse(created.expires_at), key };
    return created.token;
  }

  /** Whether suggestions can be sent. A GitHub failure is not a no: it says nothing. */
  async isInstalled(): Promise<boolean> {
    try {
      await this.installationToken();
    } catch (e) {
      if (e instanceof NotInstalledError) return false;
      console.error(e instanceof Error ? e.message : 'installation check failed');
    }
    return true;
  }

  private async repo<T>(what: string, path: string, method = 'GET', body?: unknown): Promise<T> {
    return this.request<T>(what, `${this.config.apiUrl}/repos/${this.config.repo}/${path}`, await this.installationToken(), method, body);
  }

  pulls(state: 'open' | 'all'): Promise<Pull[]> {
    return this.repo('pull requests', `pulls?state=${state}&sort=created&direction=desc&per_page=100`);
  }

  pull(number: number): Promise<Pull> {
    return this.repo('pull request', `pulls/${number}`);
  }

  async branch(name: string): Promise<{ commit: string; files: Map<string, string> }> {
    const ref = await this.repo<{ object: { sha: string } }>('branch', `git/ref/heads/${name}`);
    const tree = await this.repo<{ tree: { path: string; sha: string; type: string }[] }>('tree', `git/trees/${ref.object.sha}?recursive=1`);
    return { commit: ref.object.sha, files: new Map(tree.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha])) };
  }

  async readText(sha: string): Promise<string> {
    return new TextDecoder().decode(Uint8Array.from(atob(await this.readBase64(sha)), (c) => c.charCodeAt(0)));
  }

  async readBase64(sha: string): Promise<string> {
    return (await this.repo<{ content: string }>('blob', `git/blobs/${sha}`)).content.replace(/\s/g, '');
  }

  async createBlob(base64: string): Promise<string> {
    return (await this.repo<{ sha: string }>('blob', 'git/blobs', 'POST', { content: base64, encoding: 'base64' })).sha;
  }

  private async commit(p: Change): Promise<string> {
    const tree = await this.repo<{ sha: string }>('tree', 'git/trees', 'POST', { base_tree: p.parent, tree: p.entries });
    const commit = await this.repo<{ sha: string }>('commit', 'git/commits', 'POST', {
      message: p.title,
      tree: tree.sha,
      parents: [p.parent],
      author: { name: p.author.login, email: `${p.author.id}+${p.author.login}@users.noreply.github.com` },
    });
    return commit.sha;
  }

  /** Commits on a new branch from parent, as the contributor, and opens the PR. */
  async propose(p: Change): Promise<Pull> {
    await this.repo('branch', 'git/refs', 'POST', { ref: `refs/heads/${p.branch}`, sha: await this.commit(p) });
    try {
      return await this.repo<Pull>('pull request', 'pulls', 'POST', { title: p.title, body: p.body, head: p.branch, base: 'main' });
    } catch (e) {
      await this.repo('branch', `git/refs/heads/${p.branch}`, 'DELETE').catch(() => {}); // no orphan branch
      throw e;
    }
  }

  /** Commits on top of the branch of an open PR, never over what was pushed meanwhile. */
  async update(p: Change & { number: number }): Promise<Pull> {
    await this.repo('branch', `git/refs/heads/${p.branch}`, 'PATCH', { sha: await this.commit(p), force: false });
    return this.repo<Pull>('pull request', `pulls/${p.number}`, 'PATCH', { title: p.title, body: p.body });
  }
}

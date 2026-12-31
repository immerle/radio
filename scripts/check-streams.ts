// Lists the stations whose stream does not answer, as Markdown on stdout.
// Always exits with 0: a geo-blocked or napping station is not a build failure.
import { loadOrExit } from './data.ts';

async function problem(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'immerle-radio-check' }, signal: AbortSignal.timeout(15_000) });
    const type = res.headers.get('content-type') ?? '';
    let reason = res.ok ? null : `HTTP ${res.status}`;
    if (res.ok && /^text\/html/.test(type)) reason = 'answers with a web page';
    if (!reason && !(await res.body?.getReader().read())?.value?.length) reason = 'sends no data';
    await res.body?.cancel().catch(() => {});
    return reason;
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return err.cause?.code ?? err.name;
  }
}

const queue = loadOrExit();
const dead: string[] = [];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const reason = (await problem(s.streamUrl)) && (await problem(s.streamUrl)); // one retry
      if (reason) dead.push(`- \`${s.id}\` (${s.country}): ${reason}, \`${s.streamUrl}\``);
    }
  }),
);
if (dead.length) console.log(`These streams did not answer from GitHub's servers. Some may only be blocked there.\n\n${dead.sort().join('\n')}`);
process.exit(0);

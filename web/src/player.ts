export type PlayerState = 'idle' | 'loading' | 'live' | 'failed';

const audio = new Audio();
audio.preload = 'none';
let hls: { destroy(): void } | undefined;
let notify: (state: PlayerState) => void = () => {};
let run = 0;

audio.addEventListener('playing', () => notify('live'));
audio.addEventListener('waiting', () => notify('loading'));
audio.addEventListener('error', () => {
  if (audio.hasAttribute('src')) notify('failed');
});

export function stop(): void {
  run++;
  hls?.destroy();
  hls = undefined;
  audio.pause();
  audio.removeAttribute('src');
  audio.load(); // closes the connection: a live stream never ends by itself
  notify('idle');
}

export async function play(url: string, onState: (state: PlayerState) => void): Promise<void> {
  stop();
  const mine = run;
  notify = onState;
  notify('loading');
  try {
    const isHls = /\.m3u8$/i.test(new URL(url).pathname);
    if (isHls && !audio.canPlayType('application/vnd.apple.mpegurl')) {
      const { default: Hls } = await import('hls.js/light');
      if (mine !== run) return;
      const player = new Hls();
      hls = player;
      player.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal && mine === run) notify('failed');
      });
      player.loadSource(url);
      player.attachMedia(audio);
    } else {
      audio.src = url;
    }
    await audio.play();
  } catch (e) {
    // Browsers may refuse a sound that no click asked for: that is not a failure.
    if (mine === run) notify((e as Error).name === 'NotAllowedError' ? 'idle' : 'failed');
  }
}

import { texts } from './texts.ts';

/** The player and the search, on every page. */
export const siteText = texts({
  player: { en: 'Player', fr: 'Lecteur' },
  play: { en: 'Listen to {name}', fr: 'Écouter {name}' },
  stop: { en: 'Stop {name}', fr: 'Arrêter {name}' },
  idle: { en: 'Ready to play', fr: 'Prête à jouer' },
  loading: { en: 'Connecting...', fr: 'Connexion...' },
  live: { en: 'Live', fr: 'En direct' },
  failed: { en: 'This stream does not play here', fr: "Ce flux n'est pas lisible ici" },
  http: {
    en: 'This stream has no https, so browsers block it here. Immerle plays it.',
    fr: "Ce flux n'est pas en https, les navigateurs le bloquent ici. Immerle sait le lire.",
  },
  dial: { en: 'Turn the dial', fr: 'Tourner le bouton' },
  found1: { en: '1 station', fr: '1 station' },
  foundN: { en: '{n} stations', fr: '{n} stations' },
});

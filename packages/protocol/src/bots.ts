export const BOT_AVATAR_BODIES = [
  'round',
  'box',
  'wide',
  'legs',
  'arms',
  'taper',
  'tall',
  'pear',
  'fluff',
] as const;

export const BOT_AVATAR_EYES = ['one', 'two', 'three', 'dots'] as const;

export const BOT_AVATAR_HEADS = [
  'horns',
  'antenna',
  'feelers',
  'ears',
  'tuft',
  'none',
] as const;

export const BOT_AVATAR_MOUTHS = ['smile', 'fang', 'grin', 'flat', 'oh'] as const;

export const BOT_AVATAR_COLORS = [
  '#74b07c',
  '#7296d8',
  '#d78db2',
  '#dfa160',
  '#9c89d8',
  '#62b0ab',
  '#d77f72',
  '#a3a7b3',
] as const;

export const BOT_DEFAULT_NAMES = [
  'Glorp',
  'Blimbo',
  'Snorp',
  'Wuzzle',
  'Zibble',
  'Mumph',
  'Gribbo',
  'Plonk',
  'Fwibble',
  'Skronk',
  'Bloop',
  'Nubbins',
  'Squonk',
  'Dorple',
  'Yoink',
  'Floof',
] as const;

export type BotAvatarBody = (typeof BOT_AVATAR_BODIES)[number];
export type BotAvatarEyes = (typeof BOT_AVATAR_EYES)[number];
export type BotAvatarHead = (typeof BOT_AVATAR_HEADS)[number];
export type BotAvatarMouth = (typeof BOT_AVATAR_MOUTHS)[number];
export type BotAvatarColor = (typeof BOT_AVATAR_COLORS)[number];

export interface BotAvatar {
  body: BotAvatarBody;
  eyes: BotAvatarEyes;
  head: BotAvatarHead;
  mouth: BotAvatarMouth;
  color: BotAvatarColor;
}

/** A bot name nobody has. The comparison ignores case. */
export function pickFreeBotName(taken: readonly string[], start = 0): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  for (let round = 1; ; round += 1) {
    for (let i = 0; i < BOT_DEFAULT_NAMES.length; i += 1) {
      const base = BOT_DEFAULT_NAMES[(start + i) % BOT_DEFAULT_NAMES.length]!;
      const name = round === 1 ? base : `${base} ${round}`;
      if (!used.has(name.toLowerCase())) return name;
    }
  }
}

/** Color and body are what people tell bots apart by, so they count most. */
const AVATAR_WEIGHTS: Record<keyof BotAvatar, number> = {
  color: 3,
  body: 3,
  head: 2,
  eyes: 1,
  mouth: 1,
};

/** 0 for nothing in common, 10 for the same picture. */
export function getAvatarLikeness(a: BotAvatar, b: BotAvatar): number {
  return (Object.keys(AVATAR_WEIGHTS) as Array<keyof BotAvatar>).reduce(
    (sum, part) => sum + (a[part] === b[part] ? AVATAR_WEIGHTS[part] : 0),
    0,
  );
}

/** The avatar that looks least like the taken ones. The same seed gives the same avatar. */
export function pickDistinctAvatar(seed: string, taken: readonly BotAvatar[]): BotAvatar {
  let best = deriveBotAvatarFromId(seed);
  let bestScore = Infinity;
  for (let i = 0; i < 300 && bestScore > 0; i += 1) {
    const avatar = deriveBotAvatarFromId(i === 0 ? seed : `${seed}:${i}`);
    const likeness = taken.map((other) => getAvatarLikeness(avatar, other));
    // The closest look-alike decides, the rest only break ties.
    const score = Math.max(0, ...likeness) * 1000 + likeness.reduce((a, b) => a + b, 0);
    if (score < bestScore) {
      best = avatar;
      bestScore = score;
    }
  }
  return best;
}

function fnv1a(input: string, seed = 2166136261): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministically maps a bot ID to a valid monster avatar. */
export function deriveBotAvatarFromId(id: string): BotAvatar {
  const key = id || 'bot';
  const body = BOT_AVATAR_BODIES[fnv1a(`${key}:body`, 2166136261) % BOT_AVATAR_BODIES.length]!;
  const eyes = BOT_AVATAR_EYES[fnv1a(`${key}:eyes`, 2166136267) % BOT_AVATAR_EYES.length]!;
  const head = BOT_AVATAR_HEADS[fnv1a(`${key}:head`, 2166136279) % BOT_AVATAR_HEADS.length]!;
  const mouth = BOT_AVATAR_MOUTHS[fnv1a(`${key}:mouth`, 2166136293) % BOT_AVATAR_MOUTHS.length]!;
  const color = BOT_AVATAR_COLORS[fnv1a(`${key}:color`, 2166136301) % BOT_AVATAR_COLORS.length]!;
  return { body, eyes, head, mouth, color };
}

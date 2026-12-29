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

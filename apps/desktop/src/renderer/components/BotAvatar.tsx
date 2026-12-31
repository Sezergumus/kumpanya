import React from 'react';
import {
  BOT_AVATAR_BODIES,
  BOT_AVATAR_COLORS,
  BOT_AVATAR_EYES,
  BOT_AVATAR_HEADS,
  BOT_AVATAR_MOUTHS,
  BOT_DEFAULT_NAMES,
  type BotAvatar as BotAvatarData,
  type Task,
} from '@kumpanya/protocol';

export type BotAvatarMood = 'open' | 'work' | 'sleep' | 'happy';

export interface BotAvatarProps {
  avatar: BotAvatarData;
  size?: number;
  mood?: BotAvatarMood;
  className?: string;
}

const INK = '#29242b';

const FLUFF_PUFFS = Array.from({ length: 10 }, (_, k) => ({
  cx: Number((24 + 13.5 * Math.cos(k * 0.6283)).toFixed(2)),
  cy: Number((27.5 + 11.5 * Math.sin(k * 0.6283)).toFixed(2)),
}));

function pickOne<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

/** Grey looks switched off, so only the user picks it. */
const LIVELY_COLORS = BOT_AVATAR_COLORS.filter((color) => color !== '#a3a7b3');

/** A picture whose color and body no other bot has, as long as there are some left. */
export function pickRandomBotAvatar(taken: readonly BotAvatarData[]): BotAvatarData {
  const freeOf = <T,>(items: readonly T[], used: readonly T[]) => {
    const free = items.filter((item) => !used.includes(item));
    return free.length > 0 ? free : items;
  };
  return {
    body: pickOne(freeOf(BOT_AVATAR_BODIES, taken.map((a) => a.body))),
    eyes: pickOne(BOT_AVATAR_EYES),
    head: pickOne(BOT_AVATAR_HEADS),
    mouth: pickOne(BOT_AVATAR_MOUTHS),
    color: pickOne(freeOf(LIVELY_COLORS, taken.map((a) => a.color))),
  };
}

export function pickUnusedBotName(existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const unused = BOT_DEFAULT_NAMES.filter((name) => !taken.has(name.toLowerCase()));
  if (unused.length > 0) {
    return pickOne(unused);
  }
  return pickOne(BOT_DEFAULT_NAMES);
}

export function getBotAvatarMood(
  task: Task | undefined,
  justFinished: boolean,
): BotAvatarMood {
  if (task?.status === 'running') return 'work';
  if (justFinished) return 'happy';
  if (task?.status === 'waiting') return 'sleep';
  return 'open';
}

function Mirrored({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <g transform="matrix(-1 0 0 1 48 0)">{children}</g>
    </>
  );
}

function Feet({
  offset = 8,
  y = 43.2,
  rx = 5.4,
  fill,
}: {
  offset?: number;
  y?: number;
  rx?: number;
  fill: string;
}) {
  return (
    <>
      <ellipse cx={24 - offset} cy={y} rx={rx} ry={3.3} style={{ fill }} />
      <ellipse cx={24 + offset} cy={y} rx={rx} ry={3.3} style={{ fill }} />
    </>
  );
}

function renderHead(head: BotAvatarData['head'], dark: string): React.ReactNode {
  switch (head) {
    case 'horns':
      return (
        <Mirrored>
          <path d="M12.5 17Q5 13 7.5 4.5Q12.5 7 19 12Z" fill="#dfbd82" />
        </Mirrored>
      );
    case 'antenna':
      return (
        <>
          <path
            d="M24 13V6"
            fill="none"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ stroke: dark }}
          />
          <ellipse cx={24} cy={4.8} rx={3} ry={3} fill="#f3c655" />
        </>
      );
    case 'feelers':
      return (
        <Mirrored>
          <path
            d="M18 13Q16 6 10.5 6.5"
            fill="none"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ stroke: dark }}
          />
          <ellipse cx={9.8} cy={6.6} rx={2.7} ry={2.7} style={{ fill: dark }} />
        </Mirrored>
      );
    case 'ears':
      return (
        <Mirrored>
          <path d="M8 23L5.5 9Q5.5 6.5 8 7.5L20 13Z" style={{ fill: dark }} />
        </Mirrored>
      );
    case 'tuft':
      return (
        <path
          d="M19 13Q16 6 20 4.5Q21 8 23 8.5Q23 4 27 2.5Q27 7 27.5 8.5Q30 6 32 7Q32 11 28 14Z"
          style={{ fill: dark }}
        />
      );
    case 'none':
      return null;
  }
}

function renderEye(
  x: number,
  y: number,
  r: number,
  eyes: BotAvatarData['eyes'],
  mood: BotAvatarMood,
): React.ReactNode {
  const a = r * 0.72;
  if (mood === 'happy') {
    return (
      <path
        d={`M${x - a} ${y + a * 0.5}Q${x} ${y - a * 1.3} ${x + a} ${y + a * 0.5}`}
        fill="none"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: INK }}
      />
    );
  }
  if (mood === 'sleep') {
    return (
      <path
        d={`M${x - a} ${y}Q${x} ${y + a * 1.2} ${x + a} ${y}`}
        fill="none"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: INK }}
      />
    );
  }
  const px = x + (mood === 'work' ? r * 0.3 : 0);
  const py = y - (mood === 'work' ? r * 0.3 : 0);
  const prx = eyes === 'dots' ? 2.5 : r * 0.52;
  const pry = eyes === 'dots' ? 3.2 : r * 0.6;
  return (
    <>
      {eyes !== 'dots' && <ellipse cx={x} cy={y} rx={r} ry={r} fill="#fff" />}
      <ellipse cx={px} cy={py} rx={prx} ry={pry} style={{ fill: INK }} />
    </>
  );
}

function renderEyes(eyes: BotAvatarData['eyes'], mood: BotAvatarMood): React.ReactNode {
  switch (eyes) {
    case 'one':
      return renderEye(24, 23.5, 7.6, eyes, mood);
    case 'two':
      return (
        <>
          {renderEye(17, 23.5, 5.2, eyes, mood)}
          {renderEye(31, 23.5, 5.2, eyes, mood)}
        </>
      );
    case 'three':
      return (
        <>
          {renderEye(13.8, 25, 3.9, eyes, mood)}
          {renderEye(24, 20.5, 4.6, eyes, mood)}
          {renderEye(34.2, 25, 3.9, eyes, mood)}
        </>
      );
    case 'dots':
      return (
        <>
          {renderEye(17, 24, 3.4, eyes, mood)}
          {renderEye(31, 24, 3.4, eyes, mood)}
        </>
      );
  }
}

function renderMouth(mouth: BotAvatarData['mouth']): React.ReactNode {
  switch (mouth) {
    case 'smile':
      return (
        <path
          d="M20.5 33.5Q24 36.8 27.5 33.5"
          fill="none"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ stroke: INK }}
        />
      );
    case 'fang':
      return (
        <>
          <path d="M25 34.2l3.4-.6-1.2 3.8Z" fill="#fff" />
          <path
            d="M18.5 33Q24 36.4 29.5 33"
            fill="none"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ stroke: INK }}
          />
        </>
      );
    case 'grin':
      return (
        <>
          <path d="M17.5 32.5H30.5Q30 39 24 39Q18 39 17.5 32.5Z" fill="#5c2531" />
          <path d="M19.5 32.5h4l-2 3ZM24.5 32.5h4l-2 3Z" fill="#fff" />
        </>
      );
    case 'flat':
      return (
        <path
          d="M19.5 34.5H28.5"
          fill="none"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ stroke: INK }}
        />
      );
    case 'oh':
      return <ellipse cx={24} cy={35} rx={2.2} ry={2.7} style={{ fill: INK }} />;
  }
}

interface BodyLayout {
  node: React.ReactNode;
  topScale: number;
  topShiftY: number;
  faceShiftY: number;
}

function renderBody(body: BotAvatarData['body'], color: string, dark: string): BodyLayout {
  switch (body) {
    case 'round':
      return {
        node: (
          <>
            <Feet fill={dark} />
            <path
              d="M24 11C36 11 43 18.5 43 28.5C43 39 36 43.5 24 43.5C12 43.5 5 39 5 28.5C5 18.5 12 11 24 11Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 1,
        topShiftY: 0,
        faceShiftY: 0,
      };
    case 'box':
      return {
        node: (
          <>
            <Feet offset={9} fill={dark} />
            <path
              d="M4 23H44Q46.5 23 46.5 25.5V31Q46.5 33.5 44 33.5H4Q1.5 33.5 1.5 31V25.5Q1.5 23 4 23Z"
              style={{ fill: dark }}
            />
            <path
              d="M14 11.5H34Q42.5 11.5 42.5 20V34.5Q42.5 43 34 43H14Q5.5 43 5.5 34.5V20Q5.5 11.5 14 11.5Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 1,
        topShiftY: 0,
        faceShiftY: 0,
      };
    case 'wide':
      return {
        node: (
          <>
            <Feet offset={12} y={43.6} fill={dark} />
            <path
              d="M17 16H31Q46.5 16 46.5 31V36Q46.5 43.5 39 43.5H9Q1.5 43.5 1.5 36V31Q1.5 16 17 16Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 1.05,
        topShiftY: 4.5,
        faceShiftY: 3.2,
      };
    case 'legs':
      return {
        node: (
          <path
            d="M17 11H31Q41 11 41 21V41.5Q41 45 37.5 45H32Q28.5 45 28.5 41.5V40.5H19.5V41.5Q19.5 45 16 45H10.5Q7 45 7 41.5V21Q7 11 17 11Z"
            style={{ fill: color }}
          />
        ),
        topScale: 0.95,
        topShiftY: 0,
        faceShiftY: -1,
      };
    case 'arms':
      return {
        node: (
          <>
            <Feet offset={7} fill={dark} />
            <Mirrored>
              <path
                d="M11 32Q3.5 31 4 21"
                fill="none"
                strokeWidth={5.6}
                strokeLinecap="round"
                style={{ stroke: color }}
              />
            </Mirrored>
            <path
              d="M24 11Q39.5 11 39.5 25V34Q39.5 43.5 30 43.5H18Q8.5 43.5 8.5 34V25Q8.5 11 24 11Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 0.9,
        topShiftY: 0,
        faceShiftY: 0,
      };
    case 'taper':
      return {
        node: (
          <>
            <Feet offset={5.5} y={43.4} rx={4.4} fill={dark} />
            <path
              d="M15 11H33Q45 11 45 21.5Q45 29 38.5 34Q36 43.5 28 43.5H20Q12 43.5 9.5 34Q3 29 3 21.5Q3 11 15 11Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 1.05,
        topShiftY: 0,
        faceShiftY: -1,
      };
    case 'tall':
      return {
        node: (
          <>
            <Feet offset={6.5} y={44} rx={4.8} fill={dark} />
            <path
              d="M24 9.5Q37.5 9.5 37.5 23V34.5Q37.5 44.5 28 44.5H20Q10.5 44.5 10.5 34.5V23Q10.5 9.5 24 9.5Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 0.85,
        topShiftY: -1,
        faceShiftY: -1.5,
      };
    case 'pear':
      return {
        node: (
          <>
            <Feet offset={10} fill={dark} />
            <path
              d="M24 11Q37 11 38.5 22Q39 25 42 28.5Q45 32 44.5 36Q43.5 43.5 33 43.5H15Q4.5 43.5 3.5 36Q3 32 6 28.5Q9 25 9.5 22Q11 11 24 11Z"
              style={{ fill: color }}
            />
          </>
        ),
        topScale: 0.88,
        topShiftY: 0,
        faceShiftY: 0,
      };
    case 'fluff':
      return {
        node: (
          <>
            <Feet fill={dark} />
            {FLUFF_PUFFS.map((p, idx) => (
              <ellipse key={idx} cx={p.cx} cy={p.cy} rx={6} ry={6} style={{ fill: color }} />
            ))}
            <ellipse cx={24} cy={27.5} rx={14} ry={13} style={{ fill: color }} />
          </>
        ),
        topScale: 1,
        topShiftY: 0,
        faceShiftY: 0.5,
      };
  }
}

export function BotAvatar({
  avatar,
  size = 34,
  mood = 'open',
  className = '',
}: BotAvatarProps) {
  const dark = `color-mix(in srgb, ${avatar.color}, #1b1030 28%)`;
  const layout = renderBody(avatar.body, avatar.color, dark);
  const topTransform = `translate(${24 - 24 * layout.topScale} ${layout.topShiftY}) scale(${layout.topScale} 1)`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={`shrink-0 block ${className}`}
    >
      <g transform={topTransform}>{renderHead(avatar.head, dark)}</g>
      {layout.node}
      <g transform={`translate(0 ${layout.faceShiftY})`}>
        {renderEyes(avatar.eyes, mood)}
        {renderMouth(avatar.mouth)}
      </g>
    </svg>
  );
}

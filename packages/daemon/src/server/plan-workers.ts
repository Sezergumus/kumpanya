import crypto from 'node:crypto';
import {
  findModelPreset,
  findRisks,
  getAvatarLikeness,
  pickDistinctAvatar,
  pickFreeBotName,
  PROVIDER_DEFAULT_EFFORTS,
  RISK_AREAS,
  type Bot,
  type DetectedCli,
  type EffortLevel,
  type GuestBot,
  type OrchestrationSubtask,
  type ProviderId,
} from '@kumpanya/protocol';
import type { ParsedOrchestrationPlan } from '../cli/adapters/index.js';

type Looks = Pick<Bot, 'name' | 'avatar'>;
interface Tool {
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
}

/** Same color and same body: easy to mix up in a small picture. */
const MAX_LIKENESS = 5;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function newLooks(seed: string, others: readonly Looks[]): Looks {
  return {
    name: pickFreeBotName(
      others.map((bot) => bot.name),
      crypto.randomInt(1000),
    ),
    avatar: pickDistinctAvatar(
      seed,
      others.map((bot) => bot.avatar),
    ),
  };
}

/** Gives the guest a new name or picture if somebody else has the same by now. */
export function keepGuestDistinct(guest: GuestBot, others: readonly Looks[]): GuestBot {
  const fresh = newLooks(guest.id, others);
  return {
    ...guest,
    name: others.some((bot) => sameName(bot.name, guest.name)) ? fresh.name : guest.name,
    avatar: others.some((bot) => getAvatarLikeness(bot.avatar, guest.avatar) > MAX_LIKENESS)
      ? fresh.avatar
      : guest.avatar,
  };
}

/** The planner's choice where it exists on this computer, otherwise the bot's own settings. */
function chooseTool(wish: Partial<Tool>, own: Tool, clis: readonly DetectedCli[]): Tool {
  const installed = (id: ProviderId) => clis.find((cli) => cli.id === id && cli.installed);
  const provider =
    [wish.provider, own.provider].find((id) => id && installed(id)) ??
    clis.find((cli) => cli.installed)?.id ??
    own.provider;
  const usual: Partial<Tool> = provider === own.provider ? own : {};
  const wished = wish.model
    ? findModelPreset(provider, installed(provider)?.models, wish.model)
    : undefined;
  const model = wished?.id ?? usual.model;
  const preset =
    wished ?? (model ? findModelPreset(provider, installed(provider)?.models, model) : undefined);
  const levels = preset?.effortLevels ?? PROVIDER_DEFAULT_EFFORTS[provider];
  const effort = [wish.effort, model === usual.model ? usual.effort : undefined].find(
    (level) => level && levels.includes(level),
  );
  return { provider, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

/** Turns the planner's answer into jobs, each with a bot and a CLI that can really run. */
export function assignWorkers(
  plan: ParsedOrchestrationPlan,
  crew: readonly Bot[],
  clis: readonly DetectedCli[],
  planner: Tool,
  /** Guests of the plan before this one. They keep their name and picture. */
  known: readonly GuestBot[] = [],
): { subtasks: OrchestrationSubtask[]; guests: GuestBot[] } {
  const guests: GuestBot[] = [];
  const guestByKey = new Map<string, GuestBot>();

  const invite = (key: string, role: string, instructions: string): GuestBot => {
    const id = `bot_${crypto.randomUUID()}`;
    const same = (g: GuestBot) => g.role === role && g.instructions === instructions && !guests.includes(g);
    const guest = known.find(same) ?? {
      id,
      role,
      instructions,
      ...newLooks(id, [...crew, ...known, ...guests]),
    };
    guests.push(guest);
    guestByKey.set(key, guest);
    return guest;
  };

  const ids = plan.subtasks.map(() => `sub_${crypto.randomUUID()}`);
  const subtasks = plan.subtasks.map((job, index): OrchestrationSubtask => {
    const wanted = job.bot?.trim() ?? '';
    const member = crew.find((bot) => sameName(bot.name, wanted));
    const made = plan.guests.find((guest) => sameName(guest.key, wanted));
    const guest = member
      ? undefined
      : made
        ? (guestByKey.get(made.key) ?? invite(made.key, made.role, made.instructions))
        : invite(`job ${index}`, job.title, `You are responsible for this part: ${job.title}.`);
    const own: Tool = member ?? planner;
    const tool = chooseTool(
      {
        provider: job.provider ?? undefined,
        model: job.model ?? undefined,
        effort: job.effort ?? undefined,
      },
      own,
      clis,
    );
    const changed =
      member &&
      (tool.provider !== own.provider || tool.model !== own.model || tool.effort !== own.effort);
    // Only earlier jobs count, so two jobs can never wait for each other.
    const dependsOn = ids.slice(0, index).filter((_, i) => job.after?.includes(i + 1));
    // The names of its files count too, in case the planner did not see the risk.
    const byName = findRisks(job.ownedPaths);
    const risks = RISK_AREAS.filter((area) => job.risks?.includes(area) || byName.includes(area));
    return {
      id: ids[index]!,
      title: job.title,
      ownedPaths: job.ownedPaths,
      prompt: job.prompt,
      botId: (member ?? guest)!.id,
      ...tool,
      ...(job.modelReason && (changed || guest) ? { modelReason: job.modelReason } : {}),
      // The planner never gives a bot more rights than the user did.
      permissionMode: member?.permissionMode ?? 'auto',
      ...(dependsOn.length > 0 ? { dependsOn } : {}),
      ...(risks.length > 0 ? { risks } : {}),
      status: 'pending',
    };
  });
  return { subtasks, guests };
}

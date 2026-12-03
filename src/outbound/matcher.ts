import type { CompiledRoute } from "../config/loader.js";

export interface MessageMatchInput {
  channelId: string;
  parentChannelId: string | null;
  content: string;
  authorIsBot: boolean;
}

export interface ReactionMatchInput {
  channelId: string;
  parentChannelId: string | null;
  emojiId: string | null;
  emojiName: string | null;
  reactorIsBot: boolean;
  messageAuthorIsBot: boolean;
}

function matchesChannel(
  channelIds: string[] | undefined,
  includeThreads: boolean,
  channelId: string,
  parentChannelId: string | null
): boolean {
  if (!channelIds || channelIds.length === 0) {
    return true;
  }
  if (channelIds.includes(channelId)) {
    return true;
  }
  if (includeThreads && parentChannelId !== null && channelIds.includes(parentChannelId)) {
    return true;
  }
  return false;
}

export function matchesEmoji(
  configured: string,
  emojiId: string | null,
  emojiName: string | null
): boolean {
  if (emojiId !== null) {
    if (configured === emojiId) {
      return true;
    }
    if (emojiName !== null && configured === `${emojiName}:${emojiId}`) {
      return true;
    }
  }
  if (emojiName !== null && configured === emojiName) {
    return true;
  }
  return false;
}

export function matchMessageRoutes(
  routes: readonly CompiledRoute[],
  input: MessageMatchInput
): CompiledRoute[] {
  return routes.filter((route) => {
    if (!route.enabled || route.trigger.type !== "message") {
      return false;
    }
    if (route.trigger.ignoreBots && input.authorIsBot) {
      return false;
    }
    if (
      !matchesChannel(
        route.trigger.channelIds,
        route.trigger.includeThreads,
        input.channelId,
        input.parentChannelId
      )
    ) {
      return false;
    }
    if (route.trigger.matchRegex && !route.trigger.matchRegex.test(input.content)) {
      return false;
    }
    return true;
  });
}

export function matchReactionRoutes(
  routes: readonly CompiledRoute[],
  input: ReactionMatchInput
): CompiledRoute[] {
  if (input.reactorIsBot) {
    return [];
  }

  return routes.filter((route) => {
    if (!route.enabled || route.trigger.type !== "reaction") {
      return false;
    }
    if (route.trigger.ignoreBotMessages && input.messageAuthorIsBot) {
      return false;
    }
    if (
      !matchesChannel(
        route.trigger.channelIds,
        route.trigger.includeThreads,
        input.channelId,
        input.parentChannelId
      )
    ) {
      return false;
    }
    return matchesEmoji(route.trigger.emoji, input.emojiId, input.emojiName);
  });
}

import {
  type Client,
  Events,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import type { CompiledRoute } from "../config/loader.js";
import type { Logger } from "../logger.js";
import type { OutboundWebhookPayload, WebhookMessagePayload } from "../protocol/outbound.js";
import { createDiscordMessageActions } from "./actions.js";
import type { OutboundDispatcher } from "./dispatcher.js";
import { matchMessageRoutes, matchReactionRoutes } from "./matcher.js";

function toWebhookMessage(message: Message): WebhookMessagePayload {
  return {
    id: message.id,
    url: message.url,
    content: message.content,
    author: {
      id: message.author.id,
      username: message.author.username,
      bot: message.author.bot,
    },
    attachments: [...message.attachments.values()].map((attachment) => ({
      id: attachment.id,
      name: attachment.name,
      url: attachment.url,
      contentType: attachment.contentType,
      size: attachment.size,
    })),
    embeds: message.embeds.map((embed) => ({
      title: embed.title,
      description: embed.description,
      url: embed.url,
    })),
    createdAt: message.createdAt.toISOString(),
  };
}

function getParentChannelId(message: Message): string | null {
  return message.channel.isThread() ? message.channel.parentId : null;
}

export function registerOutboundHandlers(
  client: Client,
  routes: readonly CompiledRoute[],
  dispatcher: OutboundDispatcher,
  logger: Logger
): void {
  client.on(Events.MessageCreate, async (message) => {
    const botUserId = client.user?.id;
    if (!botUserId || message.author.id === botUserId) {
      return;
    }

    const parentChannelId = getParentChannelId(message);
    const matchedRoutes = matchMessageRoutes(routes, {
      channelId: message.channelId,
      parentChannelId,
      content: message.content,
      authorIsBot: message.author.bot,
    });

    if (matchedRoutes.length === 0) {
      return;
    }

    const actions = createDiscordMessageActions(message, botUserId, logger);
    const messagePayload = toWebhookMessage(message);

    await Promise.allSettled(
      matchedRoutes.map((route) => {
        const payload: OutboundWebhookPayload = {
          event: "message",
          route: route.name,
          guildId: message.guildId,
          channelId: message.channelId,
          parentChannelId,
          message: messagePayload,
        };
        return dispatcher.dispatch(route, payload, actions);
      })
    );
  });

  client.on(
    Events.MessageReactionAdd,
    async (rawReaction: MessageReaction | PartialMessageReaction, rawUser: User | PartialUser) => {
      const botUserId = client.user?.id;
      if (!botUserId) {
        return;
      }

      let user: User;
      try {
        user = rawUser.partial ? await rawUser.fetch() : rawUser;
      } catch (err) {
        logger.warn("Failed to fetch partial reaction user", {
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      if (user.bot || user.id === botUserId) {
        return;
      }

      let reaction: MessageReaction;
      let message: Message;
      try {
        reaction = rawReaction.partial ? await rawReaction.fetch() : rawReaction;
        message = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
      } catch (err) {
        logger.warn("Failed to fetch partial reaction or message", {
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }

      const parentChannelId = getParentChannelId(message);
      const matchedRoutes = matchReactionRoutes(routes, {
        channelId: message.channelId,
        parentChannelId,
        emojiId: reaction.emoji.id,
        emojiName: reaction.emoji.name,
        reactorIsBot: user.bot,
        messageAuthorIsBot: message.author.bot,
      });

      if (matchedRoutes.length === 0) {
        return;
      }

      const actions = createDiscordMessageActions(message, botUserId, logger);
      const messagePayload = toWebhookMessage(message);

      await Promise.allSettled(
        matchedRoutes.map((route) => {
          const payload: OutboundWebhookPayload = {
            event: "reaction",
            route: route.name,
            guildId: message.guildId,
            channelId: message.channelId,
            parentChannelId,
            message: messagePayload,
            reaction: {
              emoji: {
                id: reaction.emoji.id,
                name: reaction.emoji.name,
                identifier: reaction.emoji.identifier,
              },
              user: {
                id: user.id,
                username: user.username,
              },
            },
          };
          return dispatcher.dispatch(route, payload, actions);
        })
      );
    }
  );
}

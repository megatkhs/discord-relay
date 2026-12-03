import type { Message } from "discord.js";
import { chunkMessage } from "../discord/message-chunker.js";
import type { Logger } from "../logger.js";
import type { WebhookReply } from "../protocol/outbound.js";
import { matchesEmoji } from "./matcher.js";

export interface DiscordMessageActions {
  hasBotReaction(emoji: string): boolean;
  addReaction(emoji: string): Promise<void>;
  removeBotReaction(emoji: string): Promise<void>;
  sendReply(reply: WebhookReply): Promise<void>;
}

const NO_MENTIONS = { parse: [] } as const;

export function createDiscordMessageActions(
  message: Message,
  botUserId: string,
  logger: Logger
): DiscordMessageActions {
  const findBotReaction = (emoji: string) =>
    message.reactions.cache.find(
      (reaction) => reaction.me && matchesEmoji(emoji, reaction.emoji.id, reaction.emoji.name)
    );

  return {
    hasBotReaction(emoji: string): boolean {
      return findBotReaction(emoji) !== undefined;
    },

    async addReaction(emoji: string): Promise<void> {
      try {
        await message.react(emoji);
      } catch (err) {
        logger.warn("Failed to add reaction", {
          emoji,
          messageId: message.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },

    async removeBotReaction(emoji: string): Promise<void> {
      const reaction = findBotReaction(emoji);
      if (!reaction) {
        return;
      }
      try {
        await reaction.users.remove(botUserId);
      } catch (err) {
        logger.warn("Failed to remove bot reaction", {
          emoji,
          messageId: message.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },

    async sendReply(reply: WebhookReply): Promise<void> {
      const chunks = chunkMessage(reply.content);
      if (chunks.length === 0) {
        return;
      }

      if (reply.mode === "thread") {
        if (message.channel.isThread()) {
          for (const chunk of chunks) {
            await message.channel.send({ content: chunk, allowedMentions: NO_MENTIONS });
          }
          return;
        }

        const thread =
          message.hasThread && message.thread
            ? message.thread
            : await message.startThread({
                name: reply.threadName ?? "Relay",
              });

        for (const chunk of chunks) {
          await thread.send({ content: chunk, allowedMentions: NO_MENTIONS });
        }
        return;
      }

      if (reply.mode === "channel" && message.channel.isSendable()) {
        for (const chunk of chunks) {
          await message.channel.send({ content: chunk, allowedMentions: NO_MENTIONS });
        }
        return;
      }

      // Default: "reply"
      const [first, ...rest] = chunks;
      if (first !== undefined) {
        await message.reply({ content: first, allowedMentions: NO_MENTIONS });
      }
      if (rest.length > 0 && message.channel.isSendable()) {
        for (const chunk of rest) {
          await message.channel.send({ content: chunk, allowedMentions: NO_MENTIONS });
        }
      }
    },
  };
}

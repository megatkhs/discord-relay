import { z } from "zod";

export const MAX_REPLY_CONTENT_LENGTH = 10_000;

export interface WebhookAttachment {
  id: string;
  name: string;
  url: string;
  contentType: string | null;
  size: number;
}

export interface WebhookEmbed {
  title: string | null;
  description: string | null;
  url: string | null;
}

export interface WebhookMessagePayload {
  id: string;
  url: string;
  content: string;
  author: {
    id: string;
    username: string;
    bot: boolean;
  };
  attachments: WebhookAttachment[];
  embeds: WebhookEmbed[];
  createdAt: string;
}

export interface WebhookReactionPayload {
  emoji: {
    id: string | null;
    name: string | null;
    identifier: string;
  };
  user: {
    id: string;
    username: string;
  };
}

export interface OutboundWebhookPayload {
  event: "message" | "reaction";
  route: string;
  guildId: string | null;
  channelId: string;
  parentChannelId: string | null;
  message: WebhookMessagePayload;
  reaction?: WebhookReactionPayload;
}

export const webhookReplySchema = z.object({
  mode: z.enum(["reply", "thread", "channel"]).default("reply"),
  content: z.string().min(1).max(MAX_REPLY_CONTENT_LENGTH),
  threadName: z.string().min(1).max(100).optional(),
});

export const webhookResponseBodySchema = z.object({
  reaction: z.string().min(1).nullable().optional(),
  reply: webhookReplySchema.optional(),
});

export type WebhookReply = z.infer<typeof webhookReplySchema>;
export type WebhookResponseBody = z.infer<typeof webhookResponseBodySchema>;

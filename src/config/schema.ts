import { z } from "zod";

export const DEFAULT_REACTIONS = {
  pending: "⏳",
  success: "✅",
  failure: "❌",
} as const;

export const reactionConfigSchema = z
  .object({
    pending: z
      .string()
      .min(1)
      .nullable()
      .default(DEFAULT_REACTIONS.pending)
      .describe("Reaction added while the webhook request is in flight (null to disable)"),
    success: z
      .string()
      .min(1)
      .nullable()
      .default(DEFAULT_REACTIONS.success)
      .describe("Default reaction added when the webhook returns 2xx (null to disable)"),
    failure: z
      .string()
      .min(1)
      .nullable()
      .default(DEFAULT_REACTIONS.failure)
      .describe("Reaction added when the webhook fails or times out (null to disable)"),
  })
  .default(DEFAULT_REACTIONS);

const channelIdsSchema = z
  .array(z.string().min(1))
  .min(1)
  .optional()
  .describe("Target Discord channel IDs. Omit to match all accessible channels.");

export const messageTriggerSchema = z.object({
  type: z.literal("message"),
  channelIds: channelIdsSchema,
  match: z
    .string()
    .min(1)
    .optional()
    .describe("Optional JavaScript regular expression matched against message content"),
  ignoreBots: z
    .boolean()
    .default(true)
    .describe("Ignore messages authored by bots (default: true)"),
  includeThreads: z
    .boolean()
    .default(true)
    .describe("Also match threads whose parent channel is listed in channelIds (default: true)"),
});

export const reactionTriggerSchema = z.object({
  type: z.literal("reaction"),
  channelIds: channelIdsSchema,
  emoji: z
    .string()
    .min(1)
    .describe("Unicode emoji (e.g. '📝') or custom emoji name, ID, or 'name:id'"),
  mode: z
    .enum(["once", "every"])
    .default("once")
    .describe(
      "'once' skips messages already processed by this bot (retries allowed after failure); 'every' triggers on every reaction"
    ),
  ignoreBotMessages: z
    .boolean()
    .default(false)
    .describe(
      "Ignore reactions added to bot-authored messages (default: false so bot/RSS posts can be reacted to)"
    ),
  includeThreads: z
    .boolean()
    .default(true)
    .describe("Also match threads whose parent channel is listed in channelIds (default: true)"),
});

export const triggerSchema = z.discriminatedUnion("type", [
  messageTriggerSchema,
  reactionTriggerSchema,
]);

export const routeConfigSchema = z.object({
  name: z.string().min(1).describe("Unique identifier for this route"),
  enabled: z.boolean().default(true).describe("Whether this route is active (default: true)"),
  trigger: triggerSchema,
  webhookUrl: z.url().describe("Destination webhook URL (https://, or http:// on localhost)"),
  oidcAudience: z
    .string()
    .min(1)
    .optional()
    .describe("Optional OIDC audience claim override (defaults to the webhookUrl origin)"),
  timeoutMs: z
    .number()
    .int()
    .min(1000)
    .max(300_000)
    .default(30_000)
    .describe("HTTP request timeout in milliseconds (default: 30000)"),
  reactions: reactionConfigSchema,
});

export const routesFileSchema = z
  .object({
    $schema: z.string().optional(),
    routes: z.array(routeConfigSchema),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (const [index, route] of data.routes.entries()) {
      if (seen.has(route.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["routes", index, "name"],
          message: `Duplicate route name: "${route.name}"`,
        });
      }
      seen.add(route.name);
    }
  });

export type ReactionConfig = z.infer<typeof reactionConfigSchema>;
export type MessageTriggerConfig = z.infer<typeof messageTriggerSchema>;
export type ReactionTriggerConfig = z.infer<typeof reactionTriggerSchema>;
export type TriggerConfig = z.infer<typeof triggerSchema>;
export type RouteConfig = z.infer<typeof routeConfigSchema>;
export type RoutesFileConfig = z.infer<typeof routesFileSchema>;

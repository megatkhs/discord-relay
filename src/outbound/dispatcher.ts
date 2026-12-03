import type { CompiledRoute } from "../config/loader.js";
import type { Logger } from "../logger.js";
import type { OutboundWebhookPayload } from "../protocol/outbound.js";
import type { DiscordMessageActions } from "./actions.js";
import type { WebhookResult } from "./webhook-client.js";

export interface WebhookSender {
  send(route: CompiledRoute, payload: OutboundWebhookPayload): Promise<WebhookResult>;
}

export type DispatchOutcome = "skipped" | "ok" | "ignored" | "error";

export class OutboundDispatcher {
  private readonly webhookSender: WebhookSender;
  private readonly logger: Logger;
  private readonly inFlight = new Set<string>();

  constructor(webhookSender: WebhookSender, logger: Logger) {
    this.webhookSender = webhookSender;
    this.logger = logger;
  }

  async dispatch(
    route: CompiledRoute,
    payload: OutboundWebhookPayload,
    actions: DiscordMessageActions
  ): Promise<DispatchOutcome> {
    const dedupeKey = `${route.name}:${payload.message.id}`;

    if (route.trigger.type === "reaction" && route.trigger.mode === "once") {
      if (this.inFlight.has(dedupeKey)) {
        this.logger.debug("Skipping in-flight reaction route", {
          route: route.name,
          messageId: payload.message.id,
        });
        return "skipped";
      }

      const { pending, success } = route.reactions;
      if (
        (pending !== null && actions.hasBotReaction(pending)) ||
        (success !== null && actions.hasBotReaction(success))
      ) {
        this.logger.debug("Skipping already-processed message", {
          route: route.name,
          messageId: payload.message.id,
        });
        return "skipped";
      }
    }

    this.inFlight.add(dedupeKey);
    try {
      // Clear any previous failure marker when retrying a message.
      if (route.reactions.failure !== null && actions.hasBotReaction(route.reactions.failure)) {
        await actions.removeBotReaction(route.reactions.failure);
      }

      if (route.reactions.pending !== null) {
        await actions.addReaction(route.reactions.pending);
      }

      const result = await this.webhookSender.send(route, payload);

      if (route.reactions.pending !== null) {
        await actions.removeBotReaction(route.reactions.pending);
      }

      if (result.status === "ignored") {
        this.logger.debug("Webhook ignored event (204)", {
          route: route.name,
          messageId: payload.message.id,
        });
        return "ignored";
      }

      if (result.status === "error") {
        this.logger.warn("Webhook request failed", {
          route: route.name,
          messageId: payload.message.id,
          httpStatus: result.httpStatus,
          reason: result.reason,
        });
        if (route.reactions.failure !== null) {
          await actions.addReaction(route.reactions.failure);
        }
        return "error";
      }

      try {
        if (result.body.reply) {
          await actions.sendReply(result.body.reply);
        }
      } catch (err) {
        this.logger.error("Failed to post webhook reply to Discord", {
          route: route.name,
          messageId: payload.message.id,
          error: err instanceof Error ? err.message : String(err),
        });
        if (route.reactions.failure !== null) {
          await actions.addReaction(route.reactions.failure);
        }
        return "error";
      }

      const successReaction =
        result.body.reaction === undefined ? route.reactions.success : result.body.reaction;
      if (successReaction !== null) {
        await actions.addReaction(successReaction);
      }

      this.logger.info("Dispatched webhook route", {
        route: route.name,
        event: payload.event,
        messageId: payload.message.id,
        httpStatus: result.httpStatus,
      });

      return "ok";
    } finally {
      this.inFlight.delete(dedupeKey);
    }
  }
}

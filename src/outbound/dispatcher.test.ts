import { describe, expect, it, vi } from "vitest";
import { parseRoutesJsonc } from "../config/loader.js";
import type { Logger } from "../logger.js";
import type { OutboundWebhookPayload } from "../protocol/outbound.js";
import type { DiscordMessageActions } from "./actions.js";
import { OutboundDispatcher, type WebhookSender } from "./dispatcher.js";

const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

function createPayload(event: "message" | "reaction" = "reaction"): OutboundWebhookPayload {
  return {
    event,
    route: "summarize",
    guildId: "g1",
    channelId: "c1",
    parentChannelId: null,
    message: {
      id: "m1",
      url: "https://discord.com/channels/g1/c1/m1",
      content: "article text",
      author: { id: "u1", username: "rss-bot", bot: true },
      attachments: [],
      embeds: [],
      createdAt: "2026-12-03T00:00:00.000Z",
    },
  };
}

function createFakeActions(initialBotReactions: string[] = []) {
  const reactions = new Set(initialBotReactions);
  const log: string[] = [];

  const actions: DiscordMessageActions = {
    hasBotReaction: (emoji) => reactions.has(emoji),
    addReaction: vi.fn(async (emoji) => {
      reactions.add(emoji);
      log.push(`add:${emoji}`);
    }),
    removeBotReaction: vi.fn(async (emoji) => {
      reactions.delete(emoji);
      log.push(`remove:${emoji}`);
    }),
    sendReply: vi.fn(async (reply) => {
      log.push(`reply:${reply.mode}:${reply.content}`);
    }),
  };

  return { actions, reactions, log };
}

describe("OutboundDispatcher", () => {
  const [onceRoute, everyRoute] = parseRoutesJsonc(
    JSON.stringify({
      routes: [
        {
          name: "summarize-once",
          trigger: { type: "reaction", emoji: "📝", mode: "once" },
          webhookUrl: "https://sum.example.com/hook",
        },
        {
          name: "summarize-every",
          trigger: { type: "reaction", emoji: "🔁", mode: "every" },
          webhookUrl: "https://sum.example.com/hook",
        },
      ],
    })
  );

  if (!onceRoute || !everyRoute) {
    throw new Error("Expected test routes");
  }

  it("adds pending reaction, sends reply, and replaces pending with success", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({
        status: "ok",
        httpStatus: 200,
        body: { reply: { mode: "thread", threadName: "要約", content: "要約内容" } },
      }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);
    const { actions, log } = createFakeActions();

    const outcome = await dispatcher.dispatch(onceRoute, createPayload(), actions);

    expect(outcome).toBe("ok");
    expect(log).toEqual(["add:⏳", "remove:⏳", "reply:thread:要約内容", "add:✅"]);
  });

  it("skips already-succeeded messages in 'once' mode, but allows retry after ❌", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({ status: "ok", httpStatus: 200, body: {} }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);

    const alreadyDone = createFakeActions(["✅"]);
    expect(await dispatcher.dispatch(onceRoute, createPayload(), alreadyDone.actions)).toBe(
      "skipped"
    );
    expect(sender.send).not.toHaveBeenCalled();

    const previouslyFailed = createFakeActions(["❌"]);
    expect(await dispatcher.dispatch(onceRoute, createPayload(), previouslyFailed.actions)).toBe(
      "ok"
    );
    expect(previouslyFailed.log).toEqual(["remove:❌", "add:⏳", "remove:⏳", "add:✅"]);
  });

  it("executes again even when ✅ exists in 'every' mode", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({
        status: "ok",
        httpStatus: 200,
        body: { reaction: "✨" },
      }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);
    const { actions, log } = createFakeActions(["✅"]);

    const outcome = await dispatcher.dispatch(everyRoute, createPayload(), actions);
    expect(outcome).toBe("ok");
    expect(log).toEqual(["add:⏳", "remove:⏳", "add:✨"]);
  });

  it("removes pending reaction and adds nothing on 204 ignored", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({ status: "ignored", httpStatus: 204 }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);
    const { actions, log } = createFakeActions();

    const outcome = await dispatcher.dispatch(onceRoute, createPayload(), actions);
    expect(outcome).toBe("ignored");
    expect(log).toEqual(["add:⏳", "remove:⏳"]);
  });

  it("marks message with failure reaction on webhook error", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({ status: "error", httpStatus: 502, reason: "bad gateway" }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);
    const { actions, log } = createFakeActions();

    const outcome = await dispatcher.dispatch(onceRoute, createPayload(), actions);
    expect(outcome).toBe("error");
    expect(log).toEqual(["add:⏳", "remove:⏳", "add:❌"]);
  });

  it("marks message with failure reaction if sending Discord reply throws", async () => {
    const sender: WebhookSender = {
      send: vi.fn().mockResolvedValue({
        status: "ok",
        httpStatus: 200,
        body: { reply: { mode: "thread", content: "summary" } },
      }),
    };
    const dispatcher = new OutboundDispatcher(sender, silentLogger);
    const { actions, log } = createFakeActions();
    vi.mocked(actions.sendReply).mockRejectedValueOnce(new Error("Missing Permissions"));

    const outcome = await dispatcher.dispatch(onceRoute, createPayload(), actions);
    expect(outcome).toBe("error");
    expect(log).toEqual(["add:⏳", "remove:⏳", "add:❌"]);
  });
});

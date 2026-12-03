import { describe, expect, it, vi } from "vitest";
import { parseRoutesJsonc } from "../config/loader.js";
import type { OutboundWebhookPayload } from "../protocol/outbound.js";
import { WebhookClient } from "./webhook-client.js";

const [route] = parseRoutesJsonc(
  JSON.stringify({
    routes: [
      {
        name: "summarize",
        trigger: { type: "reaction", emoji: "📝" },
        webhookUrl: "https://sum.example.com/api/summarize",
      },
    ],
  })
);

if (!route) {
  throw new Error("Expected test route");
}

const payload: OutboundWebhookPayload = {
  event: "reaction",
  route: "summarize",
  guildId: "g1",
  channelId: "c1",
  parentChannelId: null,
  message: {
    id: "m1",
    url: "https://discord.com/channels/g1/c1/m1",
    content: "hello",
    author: { id: "u1", username: "alice", bot: false },
    attachments: [],
    embeds: [],
    createdAt: "2026-12-03T00:00:00.000Z",
  },
  reaction: {
    emoji: { id: null, name: "📝", identifier: "%F0%9F%93%9D" },
    user: { id: "u2", username: "bob" },
  },
};

describe("WebhookClient", () => {
  it("attaches OIDC Authorization header and parses 200 JSON response", async () => {
    const getAuthorizationHeader = vi.fn().mockResolvedValue("Bearer fake.jwt.token");
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          reaction: "✨",
          reply: { mode: "thread", threadName: "要約", content: "まとめ本文" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = new WebhookClient({
      authProvider: { getAuthorizationHeader },
      fetchFn,
    });

    const result = await client.send(route, payload);

    expect(getAuthorizationHeader).toHaveBeenCalledWith("https://sum.example.com");
    expect(fetchFn).toHaveBeenCalledWith(
      "https://sum.example.com/api/summarize",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer fake.jwt.token",
          "Content-Type": "application/json",
        }),
      })
    );
    expect(result).toEqual({
      status: "ok",
      httpStatus: 200,
      body: {
        reaction: "✨",
        reply: { mode: "thread", threadName: "要約", content: "まとめ本文" },
      },
    });
  });

  it("handles 204 No Content as ignored", async () => {
    const client = new WebhookClient({
      authProvider: { getAuthorizationHeader: async () => undefined },
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 })),
    });

    const result = await client.send(route, payload);
    expect(result).toEqual({ status: "ignored", httpStatus: 204 });
  });

  it("treats empty 200 response body as ok with empty object", async () => {
    const client = new WebhookClient({
      authProvider: { getAuthorizationHeader: async () => undefined },
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 200 })),
    });

    const result = await client.send(route, payload);
    expect(result).toEqual({ status: "ok", httpStatus: 200, body: {} });
  });

  it("returns error on 5xx HTTP status", async () => {
    const client = new WebhookClient({
      authProvider: { getAuthorizationHeader: async () => undefined },
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response("boom", { status: 500 })),
    });

    const result = await client.send(route, payload);
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.httpStatus).toBe(500);
    }
  });

  it("returns error when response JSON does not match schema", async () => {
    const client = new WebhookClient({
      authProvider: { getAuthorizationHeader: async () => undefined },
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ reply: { mode: "invalid", content: "hi" } }), {
          status: 200,
        })
      ),
    });

    const result = await client.send(route, payload);
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.reason).toMatch(/schema mismatch/i);
    }
  });

  it("returns error when OIDC token acquisition fails", async () => {
    const client = new WebhookClient({
      authProvider: {
        getAuthorizationHeader: vi.fn().mockRejectedValue(new Error("metadata unavailable")),
      },
      fetchFn: vi.fn<typeof fetch>(),
    });

    const result = await client.send(route, payload);
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.reason).toMatch(/metadata unavailable/);
    }
  });
});

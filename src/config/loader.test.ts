import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRoutesFile, parseRoutesJsonc } from "./loader.js";

describe("parseRoutesJsonc", () => {
  it("parses JSONC with comments, trailing commas, and defaults", () => {
    const raw = `{
      "$schema": "./routes.schema.json",
      // Routes list
      "routes": [
        {
          "name": "youtube",
          "trigger": {
            "type": "message",
            "channelIds": ["111"],
            "match": "youtu\\\\.?be",
          },
          "webhookUrl": "https://yt.example.com/hooks/youtube",
        },
        {
          "name": "summarize",
          "trigger": {
            "type": "reaction",
            "emoji": "📝",
          },
          "webhookUrl": "https://sum.example.com/api/summarize",
          "oidcAudience": "https://custom-aud.example.com",
        },
      ],
    }`;

    const routes = parseRoutesJsonc(raw);
    expect(routes).toHaveLength(2);

    const [yt, sum] = routes;
    expect(yt?.enabled).toBe(true);
    expect(yt?.oidcAudience).toBe("https://yt.example.com");
    expect(yt?.timeoutMs).toBe(30_000);
    expect(yt?.reactions).toEqual({ pending: "⏳", success: "✅", failure: "❌" });
    expect(yt?.trigger.type).toBe("message");
    if (yt?.trigger.type === "message") {
      expect(yt.trigger.ignoreBots).toBe(true);
      expect(yt.trigger.includeThreads).toBe(true);
      expect(yt.trigger.matchRegex?.test("https://youtu.be/abc")).toBe(true);
    }

    expect(sum?.oidcAudience).toBe("https://custom-aud.example.com");
    expect(sum?.trigger.type).toBe("reaction");
    if (sum?.trigger.type === "reaction") {
      expect(sum.trigger.mode).toBe("once");
      expect(sum.trigger.ignoreBotMessages).toBe(false);
    }
  });

  it("rejects duplicate route names", () => {
    const raw = JSON.stringify({
      routes: [
        {
          name: "dup",
          trigger: { type: "message" },
          webhookUrl: "https://a.example.com/hook",
        },
        {
          name: "dup",
          trigger: { type: "reaction", emoji: "📝" },
          webhookUrl: "https://b.example.com/hook",
        },
      ],
    });

    expect(() => parseRoutesJsonc(raw)).toThrow(/Duplicate route name/);
  });

  it("rejects invalid regular expressions", () => {
    const raw = JSON.stringify({
      routes: [
        {
          name: "bad-regex",
          trigger: { type: "message", match: "[unclosed" },
          webhookUrl: "https://a.example.com/hook",
        },
      ],
    });

    expect(() => parseRoutesJsonc(raw)).toThrow(/invalid regex/i);
  });

  it("allows http:// URLs on loopback hosts by default while rejecting non-loopback http:// URLs", () => {
    const loopbackConfig = JSON.stringify({
      routes: [
        {
          name: "local-name",
          trigger: { type: "message" },
          webhookUrl: "http://localhost:5173/webhook",
        },
        {
          name: "local-ipv4",
          trigger: { type: "message" },
          webhookUrl: "http://127.0.0.1:8787/hook",
        },
        {
          name: "local-ipv6",
          trigger: { type: "message" },
          webhookUrl: "http://[::1]:8787/hook",
        },
        {
          name: "local-sub",
          trigger: { type: "message" },
          webhookUrl: "http://worker.localhost:8787/hook",
        },
      ],
    });

    const remoteHttpConfig = JSON.stringify({
      routes: [
        {
          name: "remote-http",
          trigger: { type: "message" },
          webhookUrl: "http://example.com/hook",
        },
      ],
    });

    const metadataHttpConfig = JSON.stringify({
      routes: [
        {
          name: "metadata-http",
          trigger: { type: "message" },
          webhookUrl: "http://169.254.169.254/latest",
        },
      ],
    });

    expect(parseRoutesJsonc(loopbackConfig)).toHaveLength(4);
    expect(() => parseRoutesJsonc(remoteHttpConfig)).toThrow(/only https:\/\//);
    expect(() => parseRoutesJsonc(metadataHttpConfig)).toThrow(/only https:\/\//);
  });

  it("loads routes.example.jsonc cleanly", async () => {
    const routes = await loadRoutesFile(resolve(process.cwd(), "routes.example.jsonc"));
    expect(routes.length).toBeGreaterThan(0);
  });
});

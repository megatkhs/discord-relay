import { describe, expect, it } from "vitest";
import { parseRoutesJsonc } from "../config/loader.js";
import { matchesEmoji, matchMessageRoutes, matchReactionRoutes } from "./matcher.js";

const sampleRoutes = parseRoutesJsonc(
  JSON.stringify({
    routes: [
      {
        name: "youtube",
        trigger: {
          type: "message",
          channelIds: ["ch-1"],
          match: "(youtube\\.com/watch|youtu\\.be/)",
        },
        webhookUrl: "https://yt.example.com/hook",
      },
      {
        name: "no-threads",
        trigger: {
          type: "message",
          channelIds: ["ch-1"],
          includeThreads: false,
        },
        webhookUrl: "https://nt.example.com/hook",
      },
      {
        name: "disabled",
        enabled: false,
        trigger: {
          type: "message",
          channelIds: ["ch-1"],
        },
        webhookUrl: "https://disabled.example.com/hook",
      },
      {
        name: "summarize",
        trigger: {
          type: "reaction",
          channelIds: ["ch-rss"],
          emoji: "📝",
        },
        webhookUrl: "https://sum.example.com/hook",
      },
      {
        name: "custom-emoji",
        trigger: {
          type: "reaction",
          emoji: "bookmark:999888",
          ignoreBotMessages: true,
        },
        webhookUrl: "https://bm.example.com/hook",
      },
    ],
  })
);

describe("matchMessageRoutes", () => {
  it("matches channel and regex while ignoring disabled routes", () => {
    const matched = matchMessageRoutes(sampleRoutes, {
      channelId: "ch-1",
      parentChannelId: null,
      content: "check https://youtu.be/dQw4w9WgXcQ",
      authorIsBot: false,
    });
    expect(matched.map((r) => r.name)).toEqual(["youtube", "no-threads"]);
  });

  it("matches threads under a configured parent channel only when includeThreads is true", () => {
    const matched = matchMessageRoutes(sampleRoutes, {
      channelId: "thread-99",
      parentChannelId: "ch-1",
      content: "https://youtube.com/watch?v=123",
      authorIsBot: false,
    });
    expect(matched.map((r) => r.name)).toEqual(["youtube"]);
  });

  it("ignores bot-authored messages by default", () => {
    const matched = matchMessageRoutes(sampleRoutes, {
      channelId: "ch-1",
      parentChannelId: null,
      content: "https://youtu.be/123",
      authorIsBot: true,
    });
    expect(matched).toEqual([]);
  });
});

describe("matchReactionRoutes", () => {
  it("allows human reactions on bot/RSS messages by default", () => {
    const matched = matchReactionRoutes(sampleRoutes, {
      channelId: "ch-rss",
      parentChannelId: null,
      emojiId: null,
      emojiName: "📝",
      reactorIsBot: false,
      messageAuthorIsBot: true,
    });
    expect(matched.map((r) => r.name)).toEqual(["summarize"]);
  });

  it("always ignores reactions added by bots", () => {
    const matched = matchReactionRoutes(sampleRoutes, {
      channelId: "ch-rss",
      parentChannelId: null,
      emojiId: null,
      emojiName: "📝",
      reactorIsBot: true,
      messageAuthorIsBot: false,
    });
    expect(matched).toEqual([]);
  });

  it("respects ignoreBotMessages when explicitly enabled", () => {
    const onBotMsg = matchReactionRoutes(sampleRoutes, {
      channelId: "any",
      parentChannelId: null,
      emojiId: "999888",
      emojiName: "bookmark",
      reactorIsBot: false,
      messageAuthorIsBot: true,
    });
    expect(onBotMsg).toEqual([]);

    const onHumanMsg = matchReactionRoutes(sampleRoutes, {
      channelId: "any",
      parentChannelId: null,
      emojiId: "999888",
      emojiName: "bookmark",
      reactorIsBot: false,
      messageAuthorIsBot: false,
    });
    expect(onHumanMsg.map((r) => r.name)).toEqual(["custom-emoji"]);
  });
});

describe("matchesEmoji", () => {
  it("matches unicode, custom id, custom name, and name:id formats", () => {
    expect(matchesEmoji("📝", null, "📝")).toBe(true);
    expect(matchesEmoji("12345", "12345", "party")).toBe(true);
    expect(matchesEmoji("party", "12345", "party")).toBe(true);
    expect(matchesEmoji("party:12345", "12345", "party")).toBe(true);
    expect(matchesEmoji("other:12345", "12345", "party")).toBe(false);
  });
});

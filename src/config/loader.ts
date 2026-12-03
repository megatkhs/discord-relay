import { readFile } from "node:fs/promises";
import { type ParseError, parse as parseJsonc, printParseErrorCode } from "jsonc-parser";
import {
  type MessageTriggerConfig,
  type ReactionConfig,
  type ReactionTriggerConfig,
  routesFileSchema,
} from "./schema.js";

export interface CompiledMessageTrigger extends Omit<MessageTriggerConfig, "match"> {
  matchPattern?: string;
  matchRegex?: RegExp;
}

export type CompiledTrigger = CompiledMessageTrigger | ReactionTriggerConfig;

export interface CompiledRoute {
  name: string;
  enabled: boolean;
  trigger: CompiledTrigger;
  webhookUrl: string;
  oidcAudience: string;
  timeoutMs: number;
  reactions: ReactionConfig;
}

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return LOCALHOST_HOSTS.has(normalized) || normalized.endsWith(".localhost");
}

function validateWebhookUrl(rawUrl: string, routeName: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === "https:") {
    return parsed;
  }
  if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
    return parsed;
  }
  throw new Error(
    `Route "${routeName}" has disallowed webhookUrl "${rawUrl}": only https:// URLs (or http:// on localhost) are allowed`
  );
}

export function parseRoutesJsonc(rawContent: string): CompiledRoute[] {
  const parseErrors: ParseError[] = [];
  const rawObject: unknown = parseJsonc(rawContent, parseErrors, {
    allowTrailingComma: true,
    disallowComments: false,
  });

  if (parseErrors.length > 0) {
    const summary = parseErrors
      .map((err) => `${printParseErrorCode(err.error)} at offset ${err.offset}`)
      .join(", ");
    throw new Error(`Failed to parse routes JSONC: ${summary}`);
  }

  const validated = routesFileSchema.safeParse(rawObject);
  if (!validated.success) {
    const summary = validated.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid routes configuration: ${summary}`);
  }

  return validated.data.routes.map((route): CompiledRoute => {
    const parsedUrl = validateWebhookUrl(route.webhookUrl, route.name);
    const oidcAudience = route.oidcAudience ?? parsedUrl.origin;

    if (route.trigger.type === "message") {
      let matchRegex: RegExp | undefined;
      if (route.trigger.match !== undefined) {
        try {
          matchRegex = new RegExp(route.trigger.match);
        } catch (err) {
          throw new Error(
            `Route "${route.name}" has invalid regex "${route.trigger.match}": ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }

      return {
        name: route.name,
        enabled: route.enabled,
        trigger: {
          type: "message",
          channelIds: route.trigger.channelIds,
          ignoreBots: route.trigger.ignoreBots,
          includeThreads: route.trigger.includeThreads,
          matchPattern: route.trigger.match,
          matchRegex,
        },
        webhookUrl: route.webhookUrl,
        oidcAudience,
        timeoutMs: route.timeoutMs,
        reactions: route.reactions,
      };
    }

    return {
      name: route.name,
      enabled: route.enabled,
      trigger: route.trigger,
      webhookUrl: route.webhookUrl,
      oidcAudience,
      timeoutMs: route.timeoutMs,
      reactions: route.reactions,
    };
  });
}

export async function loadRoutesFile(filePath: string): Promise<CompiledRoute[]> {
  const rawContent = await readFile(filePath, "utf8");
  return parseRoutesJsonc(rawContent);
}

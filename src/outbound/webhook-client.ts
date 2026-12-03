import type { AuthHeaderProvider } from "../auth/oidc.js";
import type { CompiledRoute } from "../config/loader.js";
import {
  type OutboundWebhookPayload,
  type WebhookResponseBody,
  webhookResponseBodySchema,
} from "../protocol/outbound.js";

export type WebhookResult =
  | { status: "ok"; httpStatus: number; body: WebhookResponseBody }
  | { status: "ignored"; httpStatus: 204 }
  | { status: "error"; httpStatus?: number; reason: string };

export interface WebhookClientOptions {
  authProvider: AuthHeaderProvider;
  fetchFn?: typeof fetch;
}

export class WebhookClient {
  private readonly authProvider: AuthHeaderProvider;
  private readonly fetchFn: typeof fetch;

  constructor(options: WebhookClientOptions) {
    this.authProvider = options.authProvider;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async send(route: CompiledRoute, payload: OutboundWebhookPayload): Promise<WebhookResult> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "@megatkhs/discord-relay",
    };

    try {
      const authHeader = await this.authProvider.getAuthorizationHeader(route.oidcAudience);
      if (authHeader) {
        headers.Authorization = authHeader;
      }
    } catch (err) {
      return {
        status: "error",
        reason: `Failed to obtain OIDC token: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    let response: Response;
    try {
      response = await this.fetchFn(route.webhookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(route.timeoutMs),
      });
    } catch (err) {
      return {
        status: "error",
        reason: `Webhook request failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (response.status === 204) {
      return { status: "ignored", httpStatus: 204 };
    }

    if (!response.ok) {
      return {
        status: "error",
        httpStatus: response.status,
        reason: `Webhook returned HTTP ${response.status}`,
      };
    }

    const rawText = await response.text();
    if (rawText.trim() === "") {
      return { status: "ok", httpStatus: response.status, body: {} };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch (err) {
      return {
        status: "error",
        httpStatus: response.status,
        reason: `Webhook returned invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    const validated = webhookResponseBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      const details = validated.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      return {
        status: "error",
        httpStatus: response.status,
        reason: `Webhook response schema mismatch: ${details}`,
      };
    }

    return {
      status: "ok",
      httpStatus: response.status,
      body: validated.data,
    };
  }
}

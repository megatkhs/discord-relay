import { Events } from "discord.js";
import { createAuthHeaderProvider } from "./auth/oidc.js";
import { loadRoutesFile } from "./config/loader.js";
import { createDiscordClient } from "./discord/client.js";
import { loadDotEnvIfPresent, loadEnv } from "./env.js";
import { createLogger } from "./logger.js";
import { OutboundDispatcher } from "./outbound/dispatcher.js";
import { registerOutboundHandlers } from "./outbound/register.js";
import { WebhookClient } from "./outbound/webhook-client.js";

async function main() {
  loadDotEnvIfPresent();
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const routes = await loadRoutesFile(env.ROUTES_PATH);
  const activeCount = routes.filter((route) => route.enabled).length;

  logger.info("Loaded routes configuration", {
    routesPath: env.ROUTES_PATH,
    totalRoutes: routes.length,
    activeRoutes: activeCount,
    authMode: env.AUTH_MODE,
  });

  const authProvider = createAuthHeaderProvider(env.AUTH_MODE);
  const webhookClient = new WebhookClient({ authProvider });
  const dispatcher = new OutboundDispatcher(webhookClient, logger);
  const client = createDiscordClient();

  registerOutboundHandlers(client, routes, dispatcher, logger);

  client.once(Events.ClientReady, (readyClient) => {
    logger.info("Discord client ready", {
      userTag: readyClient.user.tag,
      guildCount: readyClient.guilds.cache.size,
    });
  });

  client.on(Events.Error, (err) => {
    logger.error("Discord client error", { error: err.message });
  });

  const shutdown = (signal: string) => {
    logger.info("Shutting down", { signal });
    client.destroy();
    process.exit(0);
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  await client.login(env.DISCORD_TOKEN);
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      message: "Fatal startup error",
      error: err instanceof Error ? err.message : String(err),
    })
  );
  process.exit(1);
});

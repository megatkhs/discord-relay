# @megatkhs/discord-relay

Discord のメッセージ投稿やリアクション追加イベントを検知し、Google OIDC ID トークン付きで外部 Webhook に中継する汎用リレー Bot です。  
GCE（`e2-micro`）での常時稼働を前提に、Bot 本体を完全ステートレスなゲートウェイに徹させ、YouTube プレイリスト収集・AI 要約などの業務ロジックを外部サービスへ自由に切り離せます。

## 主な特徴

- **JSONC ルーティング設定（`routes.jsonc`）**: コメント・末尾カンマ対応、`routes.schema.json` によるエディタ補完付き
- **2種類のトリガー**:
  - `message`: チャンネル ID・正規表現マッチ（スレッド配下も含められる）
  - `reaction`: 特定絵文字の付与（Partials 対応で再起動前の過去メッセージや RSS/Bot 投稿にも反応、`once` / `every` モード切替）
- **OIDC フェデレーション認証**: GCE のサービスアカウントから Google 署名済み ID トークンを発行して送信（シークレット管理不要）
- **Discord への結果反映**:
  - 実行中リアクション（`⏳`）→ 結果に応じて `✅` / `❌` や任意の絵文字へ付け替え
  - レスポンスの `reply` による返信（`reply` / `thread` / `channel` 選択可、2000 文字超の自動分割、メンション無効化）

---

## セットアップ

### 1. Discord Developer Portal の設定

Bot に以下を有効化・付与してください。

- **Privileged Gateway Intents**: `Message Content Intent` を ON
- **Bot 権限**:
  - `View Channels`
  - `Read Message History`（過去メッセージへのリアクション取得に必要）
  - `Add Reactions`
  - `Send Messages` / `Send Messages in Threads` / `Create Public Threads`

### 2. ローカル開発

```bash
pnpm install
cp .env.example .env
cp routes.example.jsonc routes.jsonc
```

ローカルで Webhook の認証を省いて試す場合は `.env` を以下のように設定します。

```dotenv
DISCORD_TOKEN=your-bot-token
ROUTES_PATH=./routes.jsonc
AUTH_MODE=none
LOG_LEVEL=debug
```

```bash
pnpm run dev
```

### 3. コマンド一覧

```bash
pnpm run test            # Vitest ユニットテスト
pnpm run check-types     # TypeScript 型チェック
pnpm run check           # Biome リント・フォーマットチェック
pnpm run fix             # Biome 自動修正
pnpm run build           # dist/ へビルド
pnpm run schema:generate # Zod スキーマから routes.schema.json を再生成
```

---

## `routes.jsonc` 設定リファレンス

```jsonc
{
  "$schema": "./routes.schema.json",
  "routes": [
    {
      "name": "youtube-playlist",
      "trigger": {
        "type": "message",
        "channelIds": ["123456789012345678"], // 省略時は全チャンネル対象
        "match": "(youtube\\.com/watch|youtu\\.be/)",
        "ignoreBots": true,
        "includeThreads": true
      },
      "webhookUrl": "https://youtube-collector-xxxx.a.run.app/webhook",
      // 省略時は webhookUrl の origin (https://youtube-collector-xxxx.a.run.app)
      // "oidcAudience": "https://youtube-collector-xxxx.a.run.app",
      "timeoutMs": 15000,
      "reactions": {
        "pending": "⏳",
        "success": "✅",
        "failure": "❌"
      }
    },
    {
      "name": "summarize",
      "trigger": {
        "type": "reaction",
        "channelIds": ["123456789012345678"],
        "emoji": "📝", // Unicode 絵文字 または カスタム絵文字の name / id / name:id
        "mode": "once", // "once" (未処理のみ・❌後は再試行可) | "every" (毎回実行)
        "ignoreBotMessages": false // false のままにすると RSS 等の Bot 投稿にも反応可能
      },
      "webhookUrl": "https://summarizer.megatkhs.com/webhook",
      "timeoutMs": 60000
    }
  ]
}
```

---

## Webhook プロトコル仕様

### リクエスト（Bot → Webhook）

`POST <webhookUrl>`  
ヘッダ: `Content-Type: application/json`, `Authorization: Bearer <OIDC JWT>`（`AUTH_MODE=oidc` 時）

```json
{
  "event": "reaction",
  "route": "summarize",
  "guildId": "111111111111111111",
  "channelId": "123456789012345678",
  "parentChannelId": null,
  "message": {
    "id": "999999999999999999",
    "url": "https://discord.com/channels/...",
    "content": "メッセージ本文",
    "author": { "id": "...", "username": "...", "bot": false },
    "attachments": [
      { "id": "...", "name": "...", "url": "...", "contentType": "...", "size": 1234 }
    ],
    "embeds": [{ "title": "...", "description": "...", "url": "..." }],
    "createdAt": "2026-12-03T08:00:00.000Z"
  },
  "reaction": {
    "emoji": { "id": null, "name": "📝", "identifier": "%F0%9F%93%9D" },
    "user": { "id": "...", "username": "..." }
  }
}
```

### レスポンス（Webhook → Bot）

- **`204 No Content`**: 対象外として無視（`⏳` を外すのみ）
- **`200 OK`**: 空ボディまたは以下の JSON

  ```json
  {
    "reaction": "✅",
    "reply": {
      "mode": "thread",
      "threadName": "要約",
      "content": "## 要約\n..."
    }
  }
  ```

  - `reaction`: 省略時はルート設定の `reactions.success`、`null` を返すとリアクション無し
  - `reply.mode`: `"reply"`（デフォルト）/ `"thread"`（既存スレッドに追記、無ければ作成）/ `"channel"`
  - `reply.content`: 最大 10,000 文字（2,000 文字超は Bot 側で自動分割して連投、メンション無効化）
- **`4xx` / `5xx` / タイムアウト**: `⏳` を外して `❌` を付与

---

## Webhook 受け手側の OIDC 検証方法

### Cloud Run / Cloud Functions の場合

認証コードは不要です。GCE インスタンスに紐づけたサービスアカウントへ `roles/run.invoker` を付与するだけで保護できます。

### Cloudflare Workers 等（GCP 外）の場合

Google の公開 JWKS を使って `jose` 等で検証します。

```ts
import { createRemoteJWKSet, jwtVerify } from "jose";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export async function verifyGceOidc(
  authHeader: string | null,
  expectedAudience: string,
  allowedServiceAccountEmail: string
) {
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Missing Bearer token");
  }
  const token = authHeader.slice("Bearer ".length);
  const { payload } = await jwtVerify(token, GOOGLE_JWKS, {
    issuer: "https://accounts.google.com",
    audience: expectedAudience,
  });

  if (payload.email !== allowedServiceAccountEmail || payload.email_verified !== true) {
    throw new Error("Unexpected service account");
  }
  return payload;
}
```

---

## GCE での実行例（Docker）

```bash
docker build -t discord-relay .
docker run -d --name discord-relay --restart unless-stopped \
  -e DISCORD_TOKEN="your-bot-token" \
  -e ROUTES_PATH="/app/routes.jsonc" \
  -e AUTH_MODE="oidc" \
  -v "$(pwd)/routes.jsonc:/app/routes.jsonc:ro" \
  discord-relay
```

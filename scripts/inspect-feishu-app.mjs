#!/usr/bin/env node

/**
 * Read-only helper to discover the target group `chat_id` (oc_...) and
 * same-app member `open_id` (ou_...) for a Feishu Enterprise Self-built App.
 *
 * Never prints FEISHU_APP_SECRET or tenant_access_token.
 *
 * Usage:
 *   FEISHU_APP_ID=cli_xxx FEISHU_APP_SECRET=xxx node scripts/inspect-feishu-app.mjs
 *   FEISHU_APP_ID=cli_xxx FEISHU_APP_SECRET=xxx node scripts/inspect-feishu-app.mjs --filter 花卷
 *   FEISHU_APP_ID=cli_xxx FEISHU_APP_SECRET=xxx node scripts/inspect-feishu-app.mjs --chat-id oc_xxx
 */

const FEISHU_OPEN_API_BASE = "https://open.feishu.cn";

function printHelp() {
  console.log(`Read-only Feishu Self-built App group & member open_id lookup

Usage:
  FEISHU_APP_ID=cli_xxx FEISHU_APP_SECRET=xxx node scripts/inspect-feishu-app.mjs [options]

Options:
  --filter <keyword>   Filter chats by group name substring (case-insensitive)
  --chat-id <oc_xxx>   Inspect members (name + same-app open_id) of a specific chat
  --help, -h           Show this help message

Required Feishu app scopes (read-only):
  - List bot chats:    GET /open-apis/im/v1/chats                (im:chat:readonly / im:chat)
  - List chat members: GET /open-apis/im/v1/chats/:id/members    (im:chat.members:read)
`);
}

function parseArgs(argv) {
  const options = {
    help: false,
    filter: "",
    chatId: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--filter" && argv[i + 1]) {
      options.filter = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--filter=")) {
      options.filter = arg.slice("--filter=".length);
    } else if (arg === "--chat-id" && argv[i + 1]) {
      options.chatId = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--chat-id=")) {
      options.chatId = arg.slice("--chat-id=".length);
    }
  }
  return options;
}

async function fetchJson(url, init) {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { response, data };
}

async function getTenantAccessToken(appId, appSecret) {
  const { response, data } = await fetchJson(
    `${FEISHU_OPEN_API_BASE}/open-apis/auth/v3/tenant_access_token/internal`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    },
  );
  if (!response.ok || !data || data.code !== 0 || !data.tenant_access_token) {
    throw new Error(
      `Failed to fetch tenant_access_token (HTTP ${response.status}, code=${data?.code ?? "unknown"}): ${data?.msg ?? "unknown error"}`,
    );
  }
  return data.tenant_access_token;
}

async function listBotChats(token) {
  const chats = [];
  let pageToken = "";

  do {
    const url = new URL(`${FEISHU_OPEN_API_BASE}/open-apis/im/v1/chats`);
    url.searchParams.set("page_size", "100");
    if (pageToken) url.searchParams.set("page_token", pageToken);

    const { response, data } = await fetchJson(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok || !data || data.code !== 0) {
      throw new Error(
        `GET /im/v1/chats failed (HTTP ${response.status}, code=${data?.code ?? "unknown"}): ${data?.msg ?? "unknown error"}`,
      );
    }

    for (const item of data.data?.items ?? []) {
      chats.push({
        chatId: item.chat_id,
        name: item.name || "(unnamed)",
      });
    }
    pageToken = data.data?.has_more ? (data.data?.page_token ?? "") : "";
  } while (pageToken);

  return chats;
}

async function listChatMembers(token, chatId) {
  const members = [];
  let pageToken = "";

  do {
    const url = new URL(
      `${FEISHU_OPEN_API_BASE}/open-apis/im/v1/chats/${encodeURIComponent(chatId)}/members`,
    );
    url.searchParams.set("member_id_type", "open_id");
    url.searchParams.set("page_size", "100");
    if (pageToken) url.searchParams.set("page_token", pageToken);

    const { response, data } = await fetchJson(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok || !data || data.code !== 0) {
      throw new Error(
        `GET /im/v1/chats/${chatId}/members failed (HTTP ${response.status}, code=${data?.code ?? "unknown"}): ${data?.msg ?? "unknown error"}`,
      );
    }

    for (const item of data.data?.items ?? []) {
      members.push({
        openId: item.member_id,
        name: item.name || "(unnamed)",
      });
    }
    pageToken = data.data?.has_more ? (data.data?.page_token ?? "") : "";
  } while (pageToken);

  return members;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const appId = process.env.FEISHU_APP_ID?.trim();
  const appSecret = process.env.FEISHU_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    console.error("Missing required env vars: FEISHU_APP_ID and FEISHU_APP_SECRET.");
    process.exitCode = 1;
    return;
  }

  const token = await getTenantAccessToken(appId, appSecret);

  if (options.chatId) {
    if (!/^oc_[A-Za-z0-9]+$/.test(options.chatId)) {
      console.error("Invalid --chat-id format (expected oc_...).");
      process.exitCode = 1;
      return;
    }
    const members = await listChatMembers(token, options.chatId);
    console.log(`Members in ${options.chatId} (${members.length}):`);
    for (const member of members) {
      console.log(`  ${member.openId}  ${member.name}`);
    }
    return;
  }

  const chats = await listBotChats(token);
  const keyword = options.filter.trim().toLowerCase();
  const matched = keyword
    ? chats.filter((chat) => chat.name.toLowerCase().includes(keyword))
    : chats;

  console.log(`Bot chats (${matched.length}/${chats.length}):`);
  for (const chat of matched) {
    console.log(`  ${chat.chatId}  ${chat.name}`);
  }
  if (matched.length === 1) {
    console.log(
      `\nNext: re-run with --chat-id ${matched[0].chatId} to list same-app member open_ids.`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

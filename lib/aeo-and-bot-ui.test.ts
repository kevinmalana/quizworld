import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import {
  AI_HUB_FAQS,
  buildAiHubStructuredData,
  buildHomeStructuredData,
  serializeJsonLd,
} from "./seo/structured-data";

const root = new URL("../", import.meta.url);

test("well-known MCP and Agent Card discovery manifests are valid JSON with live production endpoints", () => {
  const mcpPath = new URL("public/.well-known/mcp.json", root);
  const agentPath = new URL("public/.well-known/agent-card.json", root);
  assert.equal(existsSync(mcpPath), true);
  assert.equal(existsSync(agentPath), true);

  const mcp = JSON.parse(readFileSync(mcpPath, "utf8")) as {
    endpoint: string;
    authentication: { type: string; scopes: string[]; setupUrl: string };
    tools: string[];
  };
  assert.equal(mcp.endpoint, "https://www.quizworld.xyz/api/mcp");
  assert.equal(mcp.authentication.type, "bearer");
  assert.equal(mcp.authentication.setupUrl, "https://www.quizworld.xyz/profile?tab=account");
  assert.deepEqual(mcp.tools, [
    "create_quiz_from_source",
    "list_my_quizzes",
    "launch_live_room",
    "get_class_weak_spots",
  ]);

  const card = JSON.parse(readFileSync(agentPath, "utf8")) as {
    capabilities: {
      mcp: { endpoint: string; manifest: string };
      liveBotArena: { defaultRoomPolicy: string };
      privacy: { weakSpotsMinRespondents: number; coHostPiiFree: boolean };
    };
  };
  assert.equal(card.capabilities.mcp.endpoint, "https://www.quizworld.xyz/api/mcp");
  assert.equal(card.capabilities.mcp.manifest, "https://www.quizworld.xyz/.well-known/mcp.json");
  assert.equal(card.capabilities.liveBotArena.defaultRoomPolicy, "no_bots");
  assert.equal(card.capabilities.privacy.weakSpotsMinRespondents, 5);
  assert.equal(card.capabilities.privacy.coHostPiiFree, true);
});

test("robots.txt, sitemap, and layout expose AI/AEO discovery cleanly", () => {
  const robots = readFileSync(new URL("public/robots.txt", root), "utf8");
  for (const agent of ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "PerplexityBot", "Google-Extended"]) {
    assert.match(robots, new RegExp(`User-agent: ${agent}`));
  }
  assert.match(robots, /Sitemap: https:\/\/www\.quizworld\.xyz\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);

  const sitemapSrc = readFileSync(new URL("app/sitemap.xml/route.ts", root), "utf8");
  assert.match(sitemapSrc, /path:\s*"\/ai"/);

  const layoutSrc = readFileSync(new URL("app/layout.tsx", root), "utf8");
  assert.match(layoutSrc, /href="\/llms\.txt"/);
  assert.match(layoutSrc, /href="\/ai"/);
  assert.doesNotMatch(layoutSrc, /\/og-image\.png/);
});

test("structured JSON-LD builders emit valid Schema.org graphs and escape HTML script breaks", () => {
  const home = buildHomeStructuredData();
  const aiHub = buildAiHubStructuredData();
  assert.equal(home["@context"], "https://schema.org");
  assert.equal(aiHub["@context"], "https://schema.org");
  assert.ok(AI_HUB_FAQS.length >= 5);

  const types = (aiHub["@graph"] as Array<{ "@type": string }>).map((n) => n["@type"]);
  assert.deepEqual(types, ["WebPage", "HowTo", "FAQPage"]);

  const serialized = serializeJsonLd({ dangerous: "</script><script>alert(1)</script>" });
  assert.doesNotMatch(serialized, /<\/script>/);
  assert.match(serialized, /\\u003c\/script>/);
});

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type ClientTab = "claude-cursor" | "http-curl";

const CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      quizworld: {
        url: "https://www.quizworld.xyz/api/mcp",
        headers: {
          Authorization: "Bearer YOUR_QW_PAT_TOKEN",
        },
      },
    },
  },
  null,
  2,
);

const CURL_SNIPPET = [
  "curl -X POST https://www.quizworld.xyz/api/mcp \\",
  '  -H "Content-Type: application/json" \\',
  '  -H "Authorization: Bearer YOUR_QW_PAT_TOKEN" \\',
  `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
].join("\n");

export function McpConfigPreview() {
  const [tab, setTab] = useState<ClientTab>("claude-cursor");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const activeSnippet = tab === "claude-cursor" ? CONFIG_SNIPPET : CURL_SNIPPET;

  function handleCopy() {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    navigator.clipboard
      .writeText(activeSnippet)
      .then(() => {
        setCopied(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  }

  return (
    <div className="card ai-hub-mcp-panel">
      <div className="ai-hub-mcp-tabs" role="tablist" aria-label="MCP setup examples">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "claude-cursor"}
          className={`ai-hub-mcp-tab${tab === "claude-cursor" ? " is-active" : ""}`}
          onClick={() => setTab("claude-cursor")}
        >
          Claude / Cursor / MCP JSON
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "http-curl"}
          className={`ai-hub-mcp-tab${tab === "http-curl" ? " is-active" : ""}`}
          onClick={() => setTab("http-curl")}
        >
          Test with curl
        </button>
      </div>

      <pre className="ai-hub-code">
        <code>{activeSnippet}</code>
      </pre>

      <div className="ai-hub-mcp-footer">
        <div className="ai-hub-hero__actions">
          <button type="button" onClick={handleCopy} className="btn btn-secondary btn-compact">
            {copied ? "✅ Copied" : "📋 Copy Snippet"}
          </button>
          <Link prefetch={false} href="/profile?tab=account" className="btn btn-primary btn-compact">
            🔑 Get Your MCP Token →
          </Link>
        </div>
        <span className="text-muted">
          Endpoint: <code>https://www.quizworld.xyz/api/mcp</code>
        </span>
      </div>
    </div>
  );
}

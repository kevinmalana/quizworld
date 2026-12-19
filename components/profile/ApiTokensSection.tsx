"use client";

import { useEffect, useRef, useState } from "react";

type TokenRecord = {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  last_used_at?: string | null;
  created_at: string;
};

const ALL_SCOPES = [
  { id: "quizzes:read", label: "Read my quizzes" },
  { id: "quizzes:write", label: "Create private quiz drafts" },
  { id: "rooms:host", label: "Get live host launch links" },
  { id: "reports:read:aggregate", label: "Read PII-free weak spots" },
] as const;

export function ApiTokensSection() {
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(ALL_SCOPES.map((s) => s.id));
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<{ id: string; secret: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<"token" | "config" | null>(null);
  const [error, setError] = useState("");
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/account/tokens")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Could not load tokens"))))
      .then((data: { tokens?: TokenRecord[] }) => {
        if (!active) return;
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
      })
      .catch(() => {
        if (active) setError("Could not load MCP tokens right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  function toggleScope(scopeId: string) {
    setScopes((prev) =>
      prev.includes(scopeId)
        ? prev.length > 1 ? prev.filter((s) => s !== scopeId) : prev
        : [...prev, scopeId],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError("");
    setNewToken(null);
    try {
      const res = await fetch("/api/account/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), scopes }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        record?: TokenRecord;
        error?: string;
      };
      if (!res.ok || !data.token || !data.record) {
        throw new Error(data.error || "Could not create API token.");
      }
      setNewToken({ id: data.record.id, secret: data.token });
      setTokens((prev) => [data.record!, ...prev]);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create API token.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    if (revokingId === id) return;
    setRevokingId(id);
    setError("");
    try {
      const res = await fetch(`/api/account/tokens?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not revoke token.");
      setTokens((prev) => prev.filter((t) => t.id !== id));
      setNewToken((prev) => (prev?.id === id ? null : prev));
    } catch {
      setError("Could not revoke that token. Try again.");
    } finally {
      setRevokingId(null);
    }
  }

  function copyText(value: string, kind: "token" | "config") {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(kind);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2000);
    }).catch(() => {});
  }

  const mcpConfigSnippet = newToken
    ? JSON.stringify(
        {
          mcpServers: {
            quizworld: {
              url: "https://www.quizworld.xyz/api/mcp",
              headers: { Authorization: `Bearer ${newToken.secret}` },
            },
          },
        },
        null,
        2,
      )
    : "";

  return (
    <div className="card profile-account-card">
      <div className="profile-account-header">
        <span className="profile-account-icon">🔌</span>
        <div>
          <h3 className="profile-account-title">Plug In Your AI (MCP Tokens)</h3>
          <p className="profile-account-desc">
            Connect Claude, ChatGPT, Cursor, Gemini, or Hermes directly to QuizWorld via <code>/api/mcp</code>.
          </p>
        </div>
      </div>

      <div className="profile-account-body">
        <form onSubmit={(e) => void handleCreate(e)} className="profile-account-body">
          <input
            type="text"
            placeholder="Token name (e.g. Claude Desktop, Cursor, Hermes)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="profile-field-input"
            maxLength={80}
          />

          <div className="profile-token-scopes" role="group" aria-label="Token permissions">
            {ALL_SCOPES.map((s) => (
              <label key={s.id} className="profile-token-scope">
                <input
                  type="checkbox"
                  checked={scopes.includes(s.id)}
                  onChange={() => toggleScope(s.id)}
                />
                <span>{s.label}</span>
              </label>
            ))}
          </div>

          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="btn btn-primary"
          >
            {creating ? "Creating…" : "Create MCP Token"}
          </button>
        </form>

        {newToken && (
          <div className="profile-token-reveal" role="status">
            <p className="profile-token-reveal__title">Copy this token now — it won&apos;t be shown again:</p>
            <code className="profile-token-reveal__code">{newToken.secret}</code>
            <div className="profile-token-reveal__actions">
              <button type="button" className="btn btn-secondary btn-compact" onClick={() => copyText(newToken.secret, "token")}>
                {copiedKey === "token" ? "✅ Token Copied" : "📋 Copy Token"}
              </button>
              <button type="button" className="btn btn-secondary btn-compact" onClick={() => copyText(mcpConfigSnippet, "config")}>
                {copiedKey === "config" ? "✅ Config Copied" : "⚙️ Copy MCP Config JSON"}
              </button>
            </div>
          </div>
        )}

        {error && <div className="profile-msg profile-msg--error" role="alert">{error}</div>}

        {loading ? (
          <p className="profile-account-desc">Loading tokens…</p>
        ) : tokens.length === 0 ? (
          <p className="profile-account-desc">No active MCP tokens yet.</p>
        ) : (
          <div className="profile-token-list">
            {tokens.map((t) => (
              <div key={t.id} className="profile-token-row">
                <div>
                  <strong>{t.name}</strong>{" "}
                  <code className="profile-token-prefix">{t.token_prefix}…</code>
                  <div className="profile-account-desc">{t.scopes.join(" · ")}</div>
                </div>
                <button
                  type="button"
                  disabled={revokingId === t.id}
                  className="btn btn-secondary btn-compact"
                  onClick={() => void handleRevoke(t.id)}
                >
                  {revokingId === t.id ? "Revoking…" : "Revoke"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

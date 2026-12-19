import type { Metadata } from "next";
import Link from "next/link";
import "@/styles/ai-hub.css";
import { McpConfigPreview } from "@/components/ai/McpConfigPreview";
import {
  AI_HUB_FAQS,
  buildAiHubStructuredData,
  serializeJsonLd,
} from "@/lib/seo/structured-data";

export const metadata: Metadata = {
  title: "Connect Your AI & MCP Server — ChatGPT, Claude, Cursor & Live Bots",
  description:
    "Plug your own AI into QuizWorld. Connect Claude, ChatGPT, Cursor, or custom agents to QuizWorld's Remote MCP server (/api/mcp), build quizzes with zero API keys, or host opt-in Live Bot Arena rooms.",
  alternates: { canonical: "https://www.quizworld.xyz/ai" },
  openGraph: {
    title: "Connect Your AI & MCP Server | QuizWorld",
    description:
      "Connect Claude, ChatGPT, Cursor, or custom agents to QuizWorld via Remote MCP (/api/mcp), zero-key BYO-AI authoring, or opt-in Live Bot Arena.",
    url: "https://www.quizworld.xyz/ai",
    type: "website",
    images: [
      {
        url: "/api/og?title=Plug+Your+AI+Into+QuizWorld&category=MCP+Server+%26+AI+Agents&emoji=%F0%9F%94%8C",
        width: 1200,
        height: 630,
        alt: "Plug Your AI Into QuizWorld — MCP Server & BYO-AI",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Connect Your AI & MCP Server | QuizWorld",
    description:
      "Connect Claude, ChatGPT, Cursor, or custom agents to QuizWorld via Remote MCP (/api/mcp) or zero-key BYO-AI authoring.",
    images: [
      "/api/og?title=Plug+Your+AI+Into+QuizWorld&category=MCP+Server+%26+AI+Agents&emoji=%F0%9F%94%8C",
    ],
  },
};

const MCP_TOOLS = [
  {
    name: "create_quiz_from_source",
    scope: "quizzes:write",
    desc: "Save a validated private quiz draft (Standard or Hallucination Hunter) directly into your QuizWorld account with edit, host, and study links.",
  },
  {
    name: "list_my_quizzes",
    scope: "quizzes:read",
    desc: "List your QuizWorld decks with question counts and direct edit, host, and study links.",
  },
  {
    name: "launch_live_room",
    scope: "rooms:host",
    desc: "Generate a pre-filled 1-click host link (/host?quiz=<id>&mode=<mode>) for Classic, Survival, or Team Battle.",
  },
  {
    name: "get_class_weak_spots",
    scope: "reports:read:aggregate",
    desc: "Fetch strictly PII-free aggregate question difficulty for a finished hosted PIN (requires >= 5 respondents per question; zero student names).",
  },
] as const;

export default function ConnectAiPage() {
  const jsonLd = buildAiHubStructuredData();

  return (
    <div className="container ai-hub">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <section className="ai-hub-hero" aria-labelledby="ai-hub-title">
        <span className="ai-hub-hero__eyebrow">🔌 AI-Native Quiz Platform &amp; Remote MCP Server</span>
        <h1 id="ai-hub-title" className="font-display ai-hub-hero__title">
          Plug Your Own AI Into QuizWorld
        </h1>
        <p className="ai-hub-hero__lead">
          Use the ChatGPT, Claude, Gemini, or Cursor setup you already have — generate quizzes with zero API keys, connect directly over MCP, or invite badged AI bots into live multiplayer rooms.
        </p>
        <div className="ai-hub-hero__actions">
          <Link prefetch={false} href="/profile?tab=account" className="btn ai-hub-hero__cta-primary">
            🔑 Create MCP Token
          </Link>
          <Link prefetch={false} href="/create" className="btn ai-hub-hero__cta-secondary">
            ✨ Plug In Your Own AI (No Key Needed)
          </Link>
          <Link prefetch={false} href="/host" className="btn ai-hub-hero__cta-secondary">
            🤖 Host a Bot Arena Room
          </Link>
        </div>
      </section>

      <section className="ai-hub-grid" aria-label="Three ways to connect AI">
        <article className="card ai-hub-card">
          <div className="ai-hub-card__icon" aria-hidden="true">📋</div>
          <h2 className="ai-hub-card__title">1. Zero-Key AI Builder</h2>
          <p className="ai-hub-card__desc">
            Copy a ready-made QuizWorld prompt into ChatGPT, Claude, or Gemini — including Hallucination Hunter mode — and paste the JSON right back into the builder.
          </p>
          <Link prefetch={false} href="/create" className="btn btn-secondary btn-compact">
            Open Quiz Builder →
          </Link>
        </article>

        <article className="card ai-hub-card">
          <div className="ai-hub-card__icon" aria-hidden="true">🔌</div>
          <h2 className="ai-hub-card__title">2. Remote MCP Server</h2>
          <p className="ai-hub-card__desc">
            Connect Claude Desktop, Cursor, ChatGPT, or Hermes straight to <code>/api/mcp</code> with a revocable Personal Access Token so your AI can build decks and analyze class weak spots.
          </p>
          <Link prefetch={false} href="/profile?tab=account" className="btn btn-secondary btn-compact">
            Manage MCP Tokens →
          </Link>
        </article>

        <article className="card ai-hub-card">
          <div className="ai-hub-card__icon" aria-hidden="true">🤖</div>
          <h2 className="ai-hub-card__title">3. Live Bot Arena &amp; Co-Host</h2>
          <p className="ai-hub-card__desc">
            Normal rooms stay 100% human-only by default. Opt into <strong>Allow AI Bots</strong> or <strong>Bot Arena</strong> on Host Setup to mint temporary invite tokens for AI players or a PII-free AI Co-Host.
          </p>
          <Link prefetch={false} href="/host" className="btn btn-secondary btn-compact">
            Configure Host Lobby →
          </Link>
        </article>
      </section>

      <section className="ai-hub-section" aria-labelledby="mcp-setup-heading">
        <h2 id="mcp-setup-heading" className="font-display ai-hub-section__title">
          Connect via MCP in 60 seconds
        </h2>
        <p className="ai-hub-section__sub">
          QuizWorld implements the MCP Streamable HTTP transport (JSON-RPC 2.0) at{" "}
          <code>https://www.quizworld.xyz/api/mcp</code>. Create a scoped token in{" "}
          <Link prefetch={false} href="/profile?tab=account">Profile → Account</Link> and paste this config into your AI client:
        </p>
        <McpConfigPreview />
      </section>

      <section className="ai-hub-section" aria-labelledby="mcp-tools-heading">
        <h2 id="mcp-tools-heading" className="font-display ai-hub-section__title">
          Available MCP Tools &amp; Scopes
        </h2>
        <p className="ai-hub-section__sub">
          Every token uses least-privilege scopes, enforces 30 requests/minute, saves drafts privately by default, and never leaks individual student PII.
        </p>
        <div className="ai-hub-tools-list">
          {MCP_TOOLS.map((tool) => (
            <div key={tool.name} className="card ai-hub-tool-item">
              <div>
                <code>{tool.name}</code>{" "}
                <span className="tag tag-accent">{tool.scope}</span>
              </div>
              <p>{tool.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="ai-hub-section" aria-labelledby="ai-faq-heading">
        <h2 id="ai-faq-heading" className="font-display ai-hub-section__title">
          Frequently Asked Questions
        </h2>
        <div className="ai-hub-faq-list">
          {AI_HUB_FAQS.map((item) => (
            <article key={item.question} className="card ai-hub-faq-item">
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ai-hub-section" aria-labelledby="agent-discovery-heading">
        <h2 id="agent-discovery-heading" className="font-display ai-hub-section__title">
          Machine-Readable Agent Discovery
        </h2>
        <p className="ai-hub-section__sub">
          Building a custom agent, bot, or crawler? Point your tool at QuizWorld&apos;s public discovery files:
        </p>
        <div className="ai-hub-discovery-links">
          <a href="/llms.txt"><code>/llms.txt</code> (Concise AI overview)</a>
          <a href="/llms-full.txt"><code>/llms-full.txt</code> (Full schema &amp; rules)</a>
          <a href="/.well-known/mcp.json"><code>/.well-known/mcp.json</code> (MCP manifest)</a>
          <a href="/.well-known/agent-card.json"><code>/.well-known/agent-card.json</code> (Agent Card)</a>
        </div>
      </section>
    </div>
  );
}

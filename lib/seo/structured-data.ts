export const SITE_ORIGIN = "https://www.quizworld.xyz";

export const AI_HUB_FAQS = [
  {
    question: "Does QuizWorld have an official MCP server for Claude, ChatGPT, and Cursor?",
    answer:
      "Yes. QuizWorld hosts a free Remote MCP (Model Context Protocol) server at https://www.quizworld.xyz/api/mcp using Streamable HTTP (JSON-RPC 2.0) and scoped Personal Access Tokens (qw_pat_...) that you create in your QuizWorld Profile under Account -> Plug In Your AI.",
  },
  {
    question: "Can I use my own ChatGPT, Claude, or Gemini subscription to create quizzes without an API key?",
    answer:
      "Yes. Open https://www.quizworld.xyz/create and choose Plug In Your Own AI. Copy the generated prompt (in Standard Quiz or Hallucination Hunter mode) into any AI chat you already pay for, then paste the JSON reply back into QuizWorld to populate your quiz instantly.",
  },
  {
    question: "What can an AI assistant do through QuizWorld's MCP server?",
    answer:
      "With scoped permissions, your AI assistant can create private quiz drafts from your notes or documents (create_quiz_from_source), list your quizzes (list_my_quizzes), generate pre-filled live host launch links (launch_live_room), and read privacy-safe class weak spots (get_class_weak_spots).",
  },
  {
    question: "Can AI bots join a live QuizWorld multiplayer game?",
    answer:
      "Yes, only when the host explicitly opts in. Every live room defaults to Standard (No Bots) so regular classrooms stay human-only. Hosts can choose Allow AI Bots (Beat the Bot) or Bot Arena on /host and mint temporary signed invite tokens in the lobby. Bots are visibly badged and run on the exact same server timer as human players.",
  },
  {
    question: "How does QuizWorld protect student and player privacy when AI is connected?",
    answer:
      "MCP analytics (get_class_weak_spots) enforce a strict minimum of 5 respondents per question and strip all nicknames, player IDs, and avatars. Live AI co-hosts receive a separate zero-PII aggregate stream, and MCP drafts are always saved private until a human reviews and publishes them.",
  },
] as const;

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildHomeStructuredData() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_ORIGIN}/#organization`,
        name: "QuizWorld",
        url: SITE_ORIGIN,
        logo: `${SITE_ORIGIN}/apple-touch-icon.png`,
        description:
          "Free live multiplayer quiz platform, Kahoot alternative, and AI-native study & MCP quiz engine for up to 200 players per room.",
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        url: SITE_ORIGIN,
        name: "QuizWorld",
        publisher: { "@id": `${SITE_ORIGIN}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${SITE_ORIGIN}/explore?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_ORIGIN}/#app`,
        name: "QuizWorld",
        applicationCategory: "EducationalApplication",
        operatingSystem: "Web",
        url: SITE_ORIGIN,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        featureList: [
          "Live multiplayer quizzes for up to 200 players joining by 6-digit PIN without an account",
          "Classic, Survival, and Team Battle live game modes",
          "Remote MCP server (https://www.quizworld.xyz/api/mcp) for Claude, ChatGPT, Cursor, and custom AI agents",
          "Zero-key Plug In Your Own AI quiz builder and Hallucination Hunter mode",
          "Opt-in Live Bot Arena and PII-free AI Co-Host protocol",
          "Solo Study Hall with Flashcards, QuickFire, and post-game Drill My Misses",
        ],
      },
    ],
  };
}

export function buildAiHubStructuredData() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${SITE_ORIGIN}/ai#webpage`,
        url: `${SITE_ORIGIN}/ai`,
        name: "Connect Your AI & MCP Server | QuizWorld",
        description:
          "Connect Claude, ChatGPT, Cursor, Gemini, or custom AI agents to QuizWorld via the Remote MCP server (/api/mcp), zero-key BYO-AI quiz builder, or opt-in Live Bot Arena.",
        isPartOf: { "@id": `${SITE_ORIGIN}/#website` },
      },
      {
        "@type": "HowTo",
        name: "How to connect Claude, ChatGPT, or Cursor to QuizWorld via MCP",
        description:
          "Create a scoped Personal Access Token in QuizWorld and connect your MCP-compatible AI client to https://www.quizworld.xyz/api/mcp.",
        step: [
          {
            "@type": "HowToStep",
            position: 1,
            name: "Create a scoped MCP token",
            text: "Sign in to QuizWorld, open Profile -> Account -> Plug In Your AI (MCP Tokens), pick your permissions, and click Create MCP Token.",
            url: `${SITE_ORIGIN}/profile?tab=account`,
          },
          {
            "@type": "HowToStep",
            position: 2,
            name: "Add QuizWorld to your AI client",
            text: "Copy the generated MCP config JSON pointing to https://www.quizworld.xyz/api/mcp with your Bearer token and paste it into Claude Desktop, Cursor, or your MCP agent.",
          },
          {
            "@type": "HowToStep",
            position: 3,
            name: "Ask your AI to create and launch quizzes",
            text: "Ask your AI to generate a quiz from your notes or docs, review the private draft in QuizWorld, and open the host launch link to play live.",
          },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: AI_HUB_FAQS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
    ],
  };
}

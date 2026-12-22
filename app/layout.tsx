import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "../styles/primitives.css";
import { Navigation } from "@/components/navigation";
import { AuthProvider } from "@/components/supabase-provider";
import { ErrorBoundary } from "@/components/error-boundary";
import { CookieBanner } from "@/components/cookie-banner";

export const metadata: Metadata = {
  title: {
    default: "QuizWorld — Live Quizzes That Feel Like Game Night",
    template: "%s | QuizWorld",
  },
  description: "Free Kahoot alternative with unlimited questions. Host live multiplayer quizzes, create AWS & certification practice exams, run classroom games or trivia nights. Join by PIN — no app needed.",
  metadataBase: new URL("https://www.quizworld.xyz"),
  icons: {
    icon: [
      { url: "/favicon.ico?v=wordmark-1", sizes: "16x16 32x32 48x48" },
      { url: "/favicon.svg?v=wordmark-1", type: "image/svg+xml", sizes: "any" },
    ],
    apple: { url: "/apple-touch-icon.png?v=wordmark-1", sizes: "180x180", type: "image/png" },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://www.quizworld.xyz",
    siteName: "QuizWorld",
    title: "QuizWorld — Live Quizzes That Feel Like Game Night",
    description: "Host live multiplayer quizzes for up to 200 players, study with flashcards, or connect Claude, ChatGPT, and Cursor via QuizWorld's Remote MCP server.",
    images: [
      {
        url: "/api/og?title=QuizWorld&category=Live+Quizzes+%26+AI+MCP&emoji=%F0%9F%8E%AE",
        width: 1200,
        height: 630,
        alt: "QuizWorld — Live Quizzes & AI MCP",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "QuizWorld — Live Quizzes That Feel Like Game Night",
    description: "Host live multiplayer quizzes for up to 200 players, study with flashcards, or connect Claude, ChatGPT, and Cursor via QuizWorld's Remote MCP server.",
    images: ["/api/og?title=QuizWorld&category=Live+Quizzes+%26+AI+MCP&emoji=%F0%9F%8E%AE"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/dm-sans-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/bricolage-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="alternate" type="text/plain" title="QuizWorld AI & MCP Guide (llms.txt)" href="/llms.txt" />
      </head>
      <body>
        <AuthProvider>
          <a className="skip-link" href="#main-content">Skip to content</a>
          <Navigation />
          <main id="main-content" className="app-shell" tabIndex={-1}>
            <ErrorBoundary>
              {children}
            </ErrorBoundary>
          </main>
          <CookieBanner />
          <footer className="site-footer">
            <div className="container site-footer-inner">
              <p className="site-footer-brand">QuizWorld</p>
              <nav aria-label="Play">
                <strong>Play</strong>
                <Link prefetch={false} href="/explore">Explore</Link>
                <Link prefetch={false} href="/study">Study</Link>
                <Link prefetch={false} href="/quiz">Free Quizzes</Link>
              </nav>
              <nav aria-label="Make">
                <strong>Make</strong>
                <Link prefetch={false} href="/present">Present</Link>
                <Link prefetch={false} href="/classrooms">Classrooms</Link>
                <Link prefetch={false} href="/ai">Connect AI &amp; MCP</Link>
              </nav>
              <nav aria-label="Learn more">
                <strong>Learn more</strong>
                <Link prefetch={false} href="/kahoot-alternative">Kahoot Alternative</Link>
                <Link prefetch={false} href="/aws-practice-test">AWS Practice Test</Link>
                <a href="/llms.txt">llms.txt</a>
              </nav>
            </div>
            <div className="container site-footer-legal">
              <span>© {new Date().getFullYear()} QuizWorld</span>
              <Link prefetch={false} href="/terms">Terms of Service</Link>
              <Link prefetch={false} href="/privacy">Privacy Policy</Link>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}

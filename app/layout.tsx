import type { Metadata } from "next";
import "./globals.css";
import "../styles/game.css";
import "../styles/present.css";
import "../styles/explore.css";
import "../styles/report.css";
import "../styles/home.css";
import "../styles/solo.css";
import "../styles/profile.css";
import "../styles/builder.css";
import "../styles/study.css";
import "../styles/dashboard.css";
import "../styles/groups.css";
import "../styles/leaderboard.css";
import "../styles/achievements.css";
import "../styles/friends.css";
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
    description: "Host live quiz sessions, join games with friends, or study with AI-powered quizzes.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "QuizWorld",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "QuizWorld — Live Quizzes That Feel Like Game Night",
    description: "Host live quiz sessions, join games with friends, or study with AI-powered quizzes.",
    images: ["/og-image.png"],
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
          <footer style={{
            borderTop: "1px solid var(--line)",
            padding: "1.5rem 1rem",
            textAlign: "center",
            fontSize: "0.8125rem",
            color: "var(--muted)",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            alignItems: "center",
            gap: "0.25rem 1.25rem",
          }}>
            <span>© {new Date().getFullYear()} QuizWorld</span>
            <a href="/terms" style={{ color: "var(--muted)", textDecoration: "none" }}>Terms of Service</a>
            <a href="/privacy" style={{ color: "var(--muted)", textDecoration: "none" }}>Privacy Policy</a>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}

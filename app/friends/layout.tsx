import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Friends",
  description: "Connect with other players and compete on the friends leaderboard.",
  robots: { index: false },
};

export default function FriendsLayout({ children }: { children: React.ReactNode }) {
  return children;
}

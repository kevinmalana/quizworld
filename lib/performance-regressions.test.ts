import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function linkTags(source: string): string[] {
  return [...source.matchAll(/<Link\b[\s\S]*?>/g)].map((match) => match[0]);
}

test("high-traffic shell links do not eagerly prefetch every destination", () => {
  for (const path of [
    "../components/navigation.tsx",
    "../app/page.tsx",
    "../app/explore/explore-client.tsx",
    "../app/explore/[category]/page.tsx",
    "../app/quiz/page.tsx",
    "../app/quiz/[id]/page.tsx",
    "../components/explore/explore-quiz-card.tsx",
  ]) {
    const tags = linkTags(read(path));
    assert.ok(tags.length > 0, `${path} should contain links`);
    for (const tag of tags) {
      assert.match(tag, /prefetch=\{false\}/, `${path} contains an eager Link: ${tag}`);
    }
  }
});

test("the home explanation avoids decorative video delivery and uses locally licensed typography", () => {
  const home = read("../app/page.tsx");
  assert.doesNotMatch(home, /<video|hero-orbital-globe/);
  assert.doesNotMatch(home, /^"use client"/m, "home page stays a Server Component around leaf interactive islands");
  assert.match(home, /RoundPreview/);
  for (const name of ["bricolage-latin.woff2", "dm-sans-latin.woff2"]) {
    assert.ok(statSync(new URL(`../public/fonts/${name}`, import.meta.url)).size < 100_000);
  }
});

test("root layout loads only global CSS and fonts carry immutable cache headers", () => {
  const layout = read("../app/layout.tsx");
  for (const featureCss of [
    "game.css",
    "present.css",
    "explore.css",
    "report.css",
    "home.css",
    "solo.css",
    "profile.css",
    "builder.css",
    "study.css",
    "dashboard.css",
    "groups.css",
    "leaderboard.css",
    "achievements.css",
    "friends.css",
  ]) {
    assert.doesNotMatch(layout, new RegExp(featureCss.replace(".", "\\.")), `root layout should not globally load ${featureCss}`);
  }
  const nextConfig = read("../next.config.ts");
  assert.match(nextConfig, /woff2/, "woff2 fonts must be included in immutable cache headers");
  const exploreCreators = read("../lib/explore-creators.ts");
  assert.doesNotMatch(exploreCreators, /study-session-panels/, "creator level lookup should not pull Study UI panels");
  const qr = read("../lib/qr-code.ts");
  assert.match(qr, /await import\("qrcode"\)/, "qrcode should be dynamically imported only when generating a QR");
});

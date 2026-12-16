import { normalizeCatalogSearch, type CatalogCursor, type CatalogRow, type CatalogSort } from "./catalog-discovery";

export type ExploreFilters = { search: string; category: string; sort: CatalogSort };
export type ExploreResults = {
  quizzes: CatalogRow[];
  totalCount: number;
  hasMore: boolean;
  nextCursor: CatalogCursor | null;
  loadedCount: number;
};
type ExploreSnapshot = { filters: ExploreFilters; results: ExploreResults | null; scrollY: number; topicsOpen: boolean };

// Keep search text and public results in tab memory only, never in history state or web storage.
const snapshots = new Map<string, ExploreSnapshot>();
const ENTRY = "quizworldExploreEntry";

export function exploreScope({ search, category, sort }: ExploreFilters) {
  return JSON.stringify([normalizeCatalogSearch(search), category, sort]);
}

export function currentExploreEntry(): string | undefined {
  return window.location.pathname === "/explore" ? window.history.state?.[ENTRY] : undefined;
}

export function getExploreEntry() {
  const priorId = currentExploreEntry();
  const id = priorId ?? Math.random().toString(36).slice(2);
  const url = new URL(window.location.href);
  // Accept legacy inbound ?q= links without leaving the seed text in the current URL.
  const removeSearch = url.searchParams.has("q");
  if (removeSearch) url.searchParams.delete("q");
  if (!priorId || removeSearch) {
    window.history.replaceState({ ...window.history.state, [ENTRY]: id }, "", removeSearch ? url : undefined);
  }
  return { id, snapshot: snapshots.get(id) };
}

export function rememberExploreEntry(id: string, snapshot: ExploreSnapshot) {
  if (currentExploreEntry() !== id) return;
  snapshots.delete(id);
  snapshots.set(id, snapshot);
  if (snapshots.size > 12) {
    const oldest = snapshots.keys().next().value;
    if (oldest !== undefined) snapshots.delete(oldest);
  }
}

export function rememberExploreScroll(id: string) {
  const snapshot = snapshots.get(id);
  if (snapshot && currentExploreEntry() === id) snapshot.scrollY = window.scrollY;
}

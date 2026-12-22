import { canonicalizeCategory } from "./catalog-discovery";

/** Public category landing pages: slug to display name. */
export const SLUG_TO_CATEGORY: Record<string, string> = {
  "general-knowledge": "General Knowledge",
  "science-and-nature": "Science & Nature",
  "history": "History",
  "technology": "Technology",
  "sports": "Sports",
  "music": "Music",
  "movies": "Movies",
  "geography": "Geography",
  "mathematics": "Mathematics",
  "animals": "Animals",
  "video-games": "Video Games",
  "art-and-literature": "Art & Literature",
  "food-and-drink": "Food & Drink",
  "books": "Books",
  "mythology": "Mythology",
  "programming": "Programming",
  "space-and-astronomy": "Space & Astronomy",
  "tv-shows": "TV Shows",
  "comics-and-anime": "Comics & Anime",
  "travel-and-tourism": "Travel & Tourism",
};

export const CANONICAL_SLUG_OVERRIDES: Record<string, string> = {
  books: "art-and-literature",
};

/** Landing pages worth indexing: canonical slugs that have at least one quiz. */
export function populatedCategorySlugs(quizCategories: (string | null)[]): string[] {
  const populated = new Set(quizCategories.map(canonicalizeCategory));
  return Object.keys(SLUG_TO_CATEGORY).filter(slug =>
    !(slug in CANONICAL_SLUG_OVERRIDES) && populated.has(canonicalizeCategory(SLUG_TO_CATEGORY[slug])));
}

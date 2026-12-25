/** The categories of the books, in the order the screens list them. The API holds the same codes. */
export const CATEGORY_IDS = ['NOVEL', 'CLASSICS', 'FANTASY', 'POETRY', 'SCIENCE', 'CHILDREN', 'HISTORY'] as const;

export type CategoryId = typeof CATEGORY_IDS[number];

/** Translation key of the name of a category. */
export const categoryKey = (id: CategoryId): string => `PAGES.LANDING.CATEGORY.${id}`;

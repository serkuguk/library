export const PAGE_SIZE = 10;

export interface PageResponse<T> {
    items: T[];
    /** The page that came: the last one when the asked page is past the end. */
    page: number;
    size: number;
    total: number;
}

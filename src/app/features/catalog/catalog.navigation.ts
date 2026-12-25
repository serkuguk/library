/** `info` of a navigation from the search of the header: the catalogue then takes the focus. */
export const FROM_HEADER_SEARCH = 'header-search';

/** `info` of the navigation that follows a saved book form: the card then takes the focus. */
export const FROM_BOOK_FORM = 'book-form';

/** The address is written by hand too: anything but a whole number names no book. */
export const toBookNumber = (value: string | undefined): number | undefined => {
    const number = value && /^\d+$/.test(value) ? Number(value) : NaN;

    return Number.isSafeInteger(number) ? number : undefined;
};

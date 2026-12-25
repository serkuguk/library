/** The address is written by hand too: anything but a whole number names no record. */
export const toRecordNumber = (value: string | undefined): number | undefined => {
    const number = value && /^\d+$/.test(value) ? Number(value) : NaN;

    return Number.isSafeInteger(number) ? number : undefined;
};

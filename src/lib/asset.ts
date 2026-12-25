/**
 * Address of a test file, marked with the release's fingerprint of all of them (next.config.ts).
 * Browsers may then keep it for good, and a new release never mixes old bodies with new garments.
 */
export const asset = (path: string) => (process.env.NEXT_PUBLIC_TEST_FILES ? `${path}?v=${process.env.NEXT_PUBLIC_TEST_FILES}` : path);

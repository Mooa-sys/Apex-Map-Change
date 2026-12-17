// Keep download URLs, checksums and local paths in the main process.
export type UpdateCheck =
  | { status: 'current' | 'available'; version: string }
  | { status: 'error' | 'unavailable' };

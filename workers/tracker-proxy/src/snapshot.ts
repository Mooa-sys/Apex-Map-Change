// Use the same UTF-8 JSON in the GitCode contents API and CNB build variables.
export function encodeSnapshot(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2) + '\n');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

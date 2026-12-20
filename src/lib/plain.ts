/**
 * Deep-clone to plain JSON-safe objects at the server→client boundary
 * (guards against driver objects React's serialization rejects).
 */
export function plain<T>(value: T): T {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

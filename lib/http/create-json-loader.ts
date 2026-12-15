import { readApiError } from "@/lib/http/read-api-error";

// Only share in-flight GETs. The full URL distinguishes different token grants.
export function createJsonLoader<T>(fallback: string) {
  const pending = new Map<string, Promise<T>>();

  return (url: string) => {
    const current = pending.get(url);
    if (current) return current;

    const request = fetch(url, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, fallback));
        return (await response.json()) as T;
      })
      .finally(() => {
        pending.delete(url);
      });
    pending.set(url, request);
    return request;
  };
}

/** Sends a caught render error to the server log; never throws. */
export function reportClientError(boundary: "global" | "root", error: Error & { digest?: string }) {
  try {
    const body = JSON.stringify({
      boundary,
      message: error?.message ?? String(error),
      digest: error?.digest ?? null,
      stack: error?.stack ?? null,
      url: typeof window !== "undefined" ? window.location.href : null
    });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/client-errors", new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch("/api/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    // Reporting must never break the error screen.
  }
}

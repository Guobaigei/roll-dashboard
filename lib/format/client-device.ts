export type ParsedClientDevice = {
  label: string;
  rawDetail: string | null;
};

function detectBrowser(ua: string): string | null {
  if (/Edg\//i.test(ua)) return "Edge";
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return "Opera";
  if (/Firefox\//i.test(ua)) return "Firefox";
  if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) return "Chrome";
  if (/Safari\//i.test(ua)) return "Safari";
  return null;
}

function detectOs(ua: string): string | null {
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/Android/i.test(ua)) return "Android";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macOS";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Linux/i.test(ua)) return "Linux";
  return null;
}

function looksLikeUserAgent(value: string): boolean {
  return /^Mozilla\/\d/i.test(value) || /AppleWebKit\/|Gecko\/|Chrome\/|Safari\//i.test(value);
}

/**
 * Formats a session deviceName into a concise human-readable label.
 * Raw browser User-Agent strings become e.g. "Chrome · macOS", keeping the original string in rawDetail for tooltips.
 */
export function parseClientDeviceLabel(
  deviceName: string | null | undefined,
  clientType: string,
  clientId: string,
): ParsedClientDevice {
  const trimmed = deviceName?.trim() ?? "";

  if (!trimmed) {
    if (clientType === "cli" || clientId === "roll-cli") {
      return { label: "Roll CLI 终端", rawDetail: null };
    }
    if (clientType === "desktop" || clientId === "roll-desktop") {
      return { label: "Roll 桌面端", rawDetail: null };
    }
    return { label: "Web 浏览器", rawDetail: null };
  }

  if (looksLikeUserAgent(trimmed)) {
    const browser = detectBrowser(trimmed);
    const os = detectOs(trimmed);
    const label = [browser, os].filter(Boolean).join(" · ") || "Web 浏览器";
    return { label, rawDetail: trimmed };
  }

  return { label: trimmed, rawDetail: null };
}

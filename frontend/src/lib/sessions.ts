/**
 * Turns a user-agent string into a short, human label such as
 * "Chrome on Windows". Only used for display in the sessions list.
 */
export function describeUserAgent(userAgent: string | null | undefined): string {
  if (!userAgent || !userAgent.trim()) return "Unknown device";
  const ua = userAgent;

  let browser = "";
  if (/Edg\//.test(ua) || /\bEdge\//.test(ua)) browser = "Edge";
  else if (/OPR\//.test(ua) || /\bOpera\b/.test(ua)) browser = "Opera";
  else if (/Firefox\//.test(ua) || /FxiOS\//.test(ua)) browser = "Firefox";
  else if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) browser = "Chrome";
  else if (/Safari\//.test(ua)) browser = "Safari";
  else if (/curl\//i.test(ua)) browser = "curl";
  else if (/PostmanRuntime/i.test(ua)) browser = "Postman";

  let platform = "";
  if (/iPhone|iPad|iPod/.test(ua)) platform = "iOS";
  else if (/Android/.test(ua)) platform = "Android";
  else if (/Windows/.test(ua)) platform = "Windows";
  else if (/Mac OS X|Macintosh/.test(ua)) platform = "macOS";
  else if (/CrOS/.test(ua)) platform = "ChromeOS";
  else if (/Linux/.test(ua)) platform = "Linux";

  if (browser && platform) return `${browser} on ${platform}`;
  if (browser) return browser;
  if (platform) return platform;
  return "Recognized device";
}

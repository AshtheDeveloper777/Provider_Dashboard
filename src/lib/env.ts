import crypto from "crypto";

export function getWebhookSecret(): string {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.trim().length < 8) {
    throw new Error(
      "WEBHOOK_SECRET is missing or too short (must be at least 8 characters)."
    );
  }
  return secret.trim();
}

export function getTestToolsPassword(): string {
  const password = process.env.TEST_TOOLS_PASSWORD;
  if (!password || password.trim().length === 0) {
    throw new Error("TEST_TOOLS_PASSWORD is not configured on the server.");
  }
  return password;
}

export function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  // Deterministically derive a separate session key from WEBHOOK_SECRET when SESSION_SECRET is unset
  const webhook = getWebhookSecret();
  return crypto
    .createHmac("sha256", webhook)
    .update("prowider-test-tools-session-key")
    .digest("hex");
}

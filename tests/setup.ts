import dotenv from "dotenv";

// override: true ensures local Windows/shell DATABASE_URL doesn't shadow project .env
dotenv.config({ path: ".env", override: true });

// Ensure required server secrets exist for webhook/auth unit & integration checks
if (!process.env.WEBHOOK_SECRET) {
  process.env.WEBHOOK_SECRET = "test-webhook-secret-minimum-length-32chars";
}
if (!process.env.TEST_TOOLS_PASSWORD) {
  process.env.TEST_TOOLS_PASSWORD = "test-admin-password";
}

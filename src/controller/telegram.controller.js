const { ERROR_CODES, sendSuccess, sendError } = require("../utils/response");
const {
  isConfigured,
  processTelegramUpdate,
  registerBotCommands,
  UPDATE_TYPES,
} = require("../services/telegramBot.service");
const { secretsMatch } = require("../utils/safeCompare");

const getTelegramStatus = async (req, res) => {
  return sendSuccess(res, {
    data: {
      configured: isConfigured(),
      polling: process.env.TELEGRAM_ENABLE_POLLING === "true",
      ownerChatIdSet: Boolean(process.env.TELEGRAM_OWNER_CHAT_ID),
    },
  });
};

const handleWebhook = async (req, res) => {
  // With no secret set up, nothing can prove a message came from Telegram, so
  // every message is refused.
  if (
    !secretsMatch(
      req.get("X-Telegram-Bot-Api-Secret-Token"),
      process.env.TELEGRAM_WEBHOOK_SECRET,
    )
  ) {
    return sendError(res, {
      message: "Unauthorized Telegram webhook request.",
      code: ERROR_CODES.UNAUTHORIZED,
      errorMessage: "Unauthorized Telegram webhook request.",
      statusCode: 401,
    });
  }

  await processTelegramUpdate(req.body);
  return sendSuccess(res, { data: { ok: true } });
};

const setupWebhook = async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return sendError(res, {
      message: "TELEGRAM_BOT_TOKEN environment variable is not configured.",
      code: ERROR_CODES.VALIDATION_ERROR,
      statusCode: 400,
    });
  }

  // H-1 FIX: Require secret from env; no hardcoded fallback
  const webhookUrl =
    process.env.TELEGRAM_WEBHOOK_URL ||
    "https://abros-healthcare.onrender.com/api/telegram/webhook";
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) {
    return sendError(res, {
      message: "TELEGRAM_WEBHOOK_SECRET environment variable is not configured.",
      code: ERROR_CODES.VALIDATION_ERROR,
      statusCode: 400,
    });
  }

  try {
    const url = `https://api.telegram.org/bot${token}/setWebhook?url=${encodeURIComponent(webhookUrl)}&secret_token=${encodeURIComponent(secret)}&allowed_updates=${encodeURIComponent(JSON.stringify(UPDATE_TYPES))}`;
    const response = await fetch(url);
    const data = await response.json();
    // Webhook mode never runs the polling start-up, so register the "/" menu here.
    await registerBotCommands();
    return sendSuccess(res, { data });
  } catch (error) {
    return sendError(res, {
      message: error.message || "Failed to set Telegram webhook",
      code: ERROR_CODES.INTERNAL_ERROR,
      statusCode: 500,
    });
  }
};

module.exports = {
  getTelegramStatus,
  handleWebhook,
  setupWebhook,
};

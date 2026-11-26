import type { Logger } from "@agriex/node-common";

/**
 * Sending an SMS is the one auth step that cannot be in-house: it needs carrier
 * access. Providers plug in behind this interface; the rest of the flow doesn't change.
 */
export interface OtpDelivery {
  send(phone: string, code: string): Promise<void>;
}

export function consoleDelivery(log: Logger): OtpDelivery {
  return {
    async send(phone, code) {
      // Deliberately bypasses the redacting logger: dev-only, and the point is to see it.
      log.warn({ phone }, "OTP delivery=console (development only)");
      console.log(`\n  📱 OTP for ${phone}: ${code}\n`);
    },
  };
}

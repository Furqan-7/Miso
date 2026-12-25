import type Stripe from "stripe";
import { config } from "../config";

/** Tests put a stand-in's address here. */
export const stripeAt: Pick<Stripe.StripeConfig, "host" | "port" | "protocol" | "maxNetworkRetries"> = {};

let made: { key: string; client: Stripe } | null = null;

/** The connection to Stripe. Loaded when somebody pays: Miso on a laptop comes without it. */
export async function stripe(): Promise<Stripe> {
  const key = config.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  if (made?.key !== key) {
    const { default: Client } = await import("stripe");
    made = { key, client: new Client(key, { timeout: 15_000, maxNetworkRetries: 2, appInfo: { name: "Miso" }, telemetry: false, ...stripeAt }) };
  }
  return made.client;
}

import { api, post } from "../services/api";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (await navigator.serviceWorker.getRegistration("/sw.js"))?.pushManager.getSubscription();

/** Is this browser signed up for notifications? */
export const pushHere = async () => supported() && Notification.permission === "granted" && Boolean(await current());

/** Ask the browser, sign it up with its push service and tell our server where to reach it. */
export async function startPush() {
  if (!supported()) throw new Error("This browser can't show notifications. On an iPhone, add Miso to your home screen first.");
  const { publicKey } = await api<{ publicKey: string | null }>("/notifications/vapid");
  if (!publicKey) throw new Error("Browser notifications aren't set up on this server yet.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Your browser blocks notifications from Miso. Allow them in its site settings, then try again.");
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  await stopPush(); // an old one may belong to other keys
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await post("/notifications/push-subscribe", subscription.toJSON());
}

/** This browser stops showing notifications: when they're switched off, and when somebody signs out. */
export async function stopPush() {
  if (supported()) await (await current())?.unsubscribe();
}

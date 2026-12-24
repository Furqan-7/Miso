import { VerifyAddress } from "@/app/components/auth/VerifyAddress";

export const metadata = { title: "Confirm your email", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <VerifyAddress token={typeof token === "string" ? token : ""} />;
}

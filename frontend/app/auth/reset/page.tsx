import { ResetForm } from "@/app/components/auth/PasswordReset";

export const metadata = { title: "Choose a new password", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <ResetForm token={typeof token === "string" ? token : ""} />;
}

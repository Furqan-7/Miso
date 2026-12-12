import { PublicFooter, PublicHeader } from "./Chrome";
import { ReturnToSender } from "./ReturnToSender";
import { PAGE } from "./styles";

/** The 404 and error pages: a stamped word, a two-tone heading and the way back. */
export function StatusPage({
  word,
  fontSize,
  stamp,
  title,
  sub,
  children,
  note,
}: {
  word: string;
  fontSize?: number;
  stamp: [string, string];
  title: string;
  sub: string;
  children: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col ${PAGE}`}>
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-[1144px] flex-1 flex-col items-center justify-center px-6 py-16 text-center lg:px-0">
        <ReturnToSender word={word} fontSize={fontSize} lines={stamp} className="w-full max-w-[640px]" />
        <h1 className="mt-10 text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
          <span className="block text-white">{title}</span>
          <span className="block text-[#a9a9a9]">{sub}</span>
        </h1>
        <div className="mt-[30px] flex items-center justify-center gap-2">{children}</div>
        {note && <p className="mt-6 font-mono text-[11px] text-[#5f5f5f]">{note}</p>}
      </main>
      <PublicFooter />
    </div>
  );
}

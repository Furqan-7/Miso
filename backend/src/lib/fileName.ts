/** Name for a PDF that leaves by email. Plain letters, because some mail systems mangle anything else. */
export function fileName(text: string, otherwise: string): string {
  const plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80);
  return `${plain || otherwise}.pdf`;
}

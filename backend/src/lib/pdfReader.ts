/** The process that `readPdf` in pdf.ts starts for each file. */
import { textOf } from "./pdfText";

process.once("message", (file) => {
  textOf(file as Uint8Array).then(
    (read) => process.send!({ read }),
    (e) => process.send!({ error: String(e) }),
  );
});

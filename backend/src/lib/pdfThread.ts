/** The thread that `readPdf` in pdf.ts starts for each file. */
import { parentPort, workerData } from "node:worker_threads";
import { textOf } from "./pdfText";

parentPort!.postMessage(await textOf(workerData as Uint8Array));

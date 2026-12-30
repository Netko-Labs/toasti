/** The far end of Toasti's pipe, slow to read: it answers with what arrived, in pieces. */
import { readSync, writeSync } from "node:fs";

const [READ, WRITE] = [3, 4];
const say = (line: string) => writeSync(WRITE, `${line}\n`);

say('{"type":"hello","version":1,"features":["webContents","pieces"]}');
Bun.sleepSync(400);
const buffer = Buffer.alloc(65536);
let text = Buffer.alloc(0);
while (!text.includes('{"type":"quit"}\n')) {
  const read = readSync(READ, buffer);
  if (read === 0) break;
  text = Buffer.concat([text, buffer.subarray(0, read)]);
}
const lines = text.toString().split("\n");
const pieces = lines.filter((line) => line[0] === "+" || line[0] === "-");
const { entries } = JSON.parse(pieces.map((line) => line.slice(1)).join(""));
const answer = JSON.stringify({ type: "historyResults", request: Math.max(...lines.map((line) => Buffer.byteLength(line))), entries, end: true });
for (let at = 0; at < answer.length; at += 200000) say(`${at + 200000 < answer.length ? "+" : "-"}${answer.slice(at, at + 200000)}`);

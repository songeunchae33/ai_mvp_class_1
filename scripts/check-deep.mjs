// 심화 문제 파일(data/deep.json) 검사: node scripts/check-deep.mjs
// 날마다 5문제를 더한 뒤 커밋하기 전에 돌린다. 문제가 있으면 이유를 적고 1로 끝난다.
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const block = app.slice(app.indexOf("const BASIC_Q = ["), app.indexOf("\n];", app.indexOf("const BASIC_Q = [")));
const nBasic = (block.match(/^\s{2}\[\[/gm) || []).length; // 경제 기초 문제 수 (basic-1 ~ basic-N)
const terms = [...block.matchAll(/^\s{2}\[\[[^\]]*\], "([^"]+)"/gm)].map((m) => m[1]);

let j;
try { j = JSON.parse(readFileSync(new URL("../data/deep.json", import.meta.url), "utf8")); }
catch (e) { console.error("data/deep.json을 읽지 못했어요:", e.message); process.exit(1); }

const errs = [], ids = new Set(), qs = new Set(), perDay = {}, perBase = {};
for (const [i, it] of (j.items || []).entries()) {
  const at = `items[${i}] ${it?.id || ""}`;
  if (!/^d\d{8}-\d+$/.test(it?.id || "")) errs.push(`${at}: id는 d날짜-번호 (예: d20261129-1)`);
  if (ids.has(it.id)) errs.push(`${at}: id가 겹쳐요`); ids.add(it.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || "") || it.id?.slice(1, 9) !== (it.date || "").replaceAll("-", "")) errs.push(`${at}: date가 없거나 id 날짜와 달라요`);
  const n = Number((it.base || "").replace("basic-", ""));
  if (!/^basic-\d+$/.test(it.base || "") || n < 1 || n > nBasic) errs.push(`${at}: base는 basic-1 ~ basic-${nBasic}`);
  if (typeof it.q !== "string" || it.q.length < 10) errs.push(`${at}: 문제(q)가 너무 짧아요`);
  if (qs.has(it.q)) errs.push(`${at}: 같은 문제가 이미 있어요`); qs.add(it.q);
  if (!Array.isArray(it.choices) || it.choices.length !== 4 || new Set(it.choices).size !== 4 || it.choices.some((c) => typeof c !== "string" || !c.trim())) errs.push(`${at}: 보기는 서로 다른 글자 4개(정답 먼저)`);
  if (typeof it.ex !== "string" || it.ex.length < 40) errs.push(`${at}: 해설(ex)이 너무 짧아요(정답 이유 + 현실 경제 개념)`);
  perDay[it.date] = (perDay[it.date] || 0) + 1;
  perBase[it.base] = (perBase[it.base] || 0) + 1;
}
for (const [d, n] of Object.entries(perDay)) if (n > 5) errs.push(`${d}: 하루 5문제가 넘어요(${n})`);

if (errs.length) { console.error(errs.join("\n")); process.exit(1); }
const order = Array.from({ length: nBasic }, (_, i) => `basic-${i + 1}`).sort((a, b) => (perBase[a] || 0) - (perBase[b] || 0) || Number(a.slice(6)) - Number(b.slice(6)));
console.log(`ok · 심화 문제 ${ids.size}개 · 날짜 ${Object.keys(perDay).length}일`);
console.log("다음에 만들 화제(문제가 적은 순 5개):", order.slice(0, 5).map((b) => `${b} ${terms[Number(b.slice(6)) - 1] || ""}`).join(" · "));

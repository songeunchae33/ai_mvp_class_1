// 뉴스 (2026-12 개편): 국내 = 피비(사용자의 뮤즈 AI)가 보내 주는 뉴스, 해외 = 서버가 1시간마다 GDELT·BBC·Guardian에서 모음.
// 둘을 합쳐 30분에 한 번(피비가 새로 보내면 바로) 제미나이가 중요한 순서·해설을 매긴다(api/_news.js newsBoard). 국내 뉴스를 이 서버가 직접 모으지는 않는다.
// POST /api/news?ingest=1  (머리글 Authorization: Bearer MUSE_INGEST_TOKEN) body { items: [{ title, url, source, summary, publishedAt }] } → 피비가 보내는 곳
// GET  /api/news?interests=삼성전자,여행  → { board(중요한 순·해설), issues(국내 3), forYou(관심사 3), global(해외 3), keywords }  (&full=1 이면 더 많이 + daily(데일리 뉴스픽 1~10위))
// GET  /api/news?cron=pick                → Vercel이 매일 아침 부름: 오전 9시 30분 기준 데일리 뉴스픽을 만들어 둠(이미 있으면 그대로)
// GET  /api/news?q=FOMC                   → 모아 둔 피비·해외 뉴스에서 그 낱말이 든 것
// GET  /api/news?check=1                  → 점검: 피비가 마지막으로 보낸 시각·개수, 해외 모은 시각, 순위 10개
import crypto from "node:crypto";
import { cache, quota, adminReady, fsSet, fsReq, fromFs } from "./_util.js";
import { PREF_QUERY, keywords, searchUrl, museIngest, museItems, globalPool, newsBoard, newsDaily, pickSlot, addImages, CATS } from "./_news.js";
import { interestWords, normTitle } from "./_policy.js";

const kst = (t) => (t ? new Date(t + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " (한국)" : null);
const sameTok = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const textOf = (it) => normTitle(`${it.title} ${it.summary || ""} ${it.why || ""}`);
// 관심사마다: 그 관심사 낱말이 든 뉴스 중 중요한 순으로 하나씩. 맨 앞은 모두에게 '오늘 꼭 알기'(가장 중요한 국내 뉴스)
function pickForYou(board, interests, want) {
  const out = [], used = new Set();
  const top = board.find((x) => x.origin === "muse" && x.score >= 7);
  if (top) { out.push({ ...top, tag: "오늘 꼭 알기" }); used.add(top.url); }
  for (let round = 0; round < 6 && out.length < want; round++) for (const i of interests) {
    if (out.length >= want) break;
    const words = [i, ...interestWords(i)];
    const it = board.find((x) => !used.has(x.url) && words.some((w) => textOf(x).includes(w)));
    if (it) { used.add(it.url); out.push({ ...it, tag: i }); }
  }
  return out;
}

export default async function handler(req, res) {
  const full = req.query.full === "1";

  // 피비(뮤즈 AI)가 뉴스를 보내는 곳
  // POST는 주소에 ?ingest=1이 빠져도 모두 '받기'로 본다(예전엔 빠지면 뉴스 목록을 200으로 돌려줘 피비는 성공인 줄 알았음)
  if (req.query.ingest === "1" || req.method === "POST") {
    res.setHeader("Cache-Control", "no-store");
    // 시도할 때마다 결과를 남겨 점검 주소(?check=1)에서 보이게 (토큰 값은 남기지 않음)
    const done = (status, body) => {
      if (adminReady()) fsSet("newsMuse/last", { at: Date.now(), status, msg: String(body.error || (body.ok ? `저장 ${body.saved}건 (쌓인 ${body.total}건)` : "")).slice(0, 120), query: req.query.ingest === "1", auth: !!req.headers.authorization, method: req.method }).catch(() => {});
      return res.status(status).json(body);
    };
    if (req.method !== "POST") return done(405, { error: "POST로 보내 주세요" });
    const want = process.env.MUSE_INGEST_TOKEN, tok = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!want) return done(503, { error: "서버에 MUSE_INGEST_TOKEN이 아직 설정되지 않았어요(Vercel 환경 변수 + Redeploy)" });
    if (!tok) return done(401, { error: "Authorization: Bearer <토큰> 머리글이 없어요" });
    if (!sameTok(tok, want)) return done(401, { error: "토큰이 맞지 않아요" });
    if (!adminReady()) return done(503, { error: "저장소(Firestore)가 연결되지 않았어요" });
    const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
    const items = body?.items ?? body?.news ?? body?.articles ?? body;
    if (!items || typeof items !== "object" || (Array.isArray(items) && !items.length)) return done(400, { error: "items가 비어 있거나 JSON이 아니에요 (Content-Type: application/json)" });
    try {
      const r = await museIngest(items);
      if (!r.saved && !r.total) return done(400, { error: `받은 ${r.ignored}건 모두 title·url이 없어 버렸어요` });
      newsBoard(true).catch((e) => console.error("board after ingest", e.message)); // 새 뉴스가 오면 순위를 바로 다시
      return done(200, { ok: true, ...r, message: `저장 ${r.saved}건, 지금 쌓인 국내 뉴스 ${r.total}건` });
    } catch (e) { console.error(e); return done(500, { error: "저장하지 못했어요: " + String(e.message).slice(0, 120) }); }
  }

  if (!adminReady()) return res.status(200).json({ sample: true, board: [], issues: [], forYou: [], global: [], keywords: [], note: "저장소(Firestore)가 연결되지 않았어요" });

  if (req.query.cron === "pick") {
    res.setHeader("Cache-Control", "no-store");
    try { const D = await newsDaily(); return res.status(200).json({ day: D.day, n: D.items.length }); }
    catch (e) { console.error(e); return res.status(200).json({ error: String(e.message).slice(0, 80) }); }
  }

  // 점검용: 휴대폰 브라우저로 /api/news?check=1
  if (req.query.check === "1") {
    res.setHeader("Cache-Control", "no-store");
    try {
      const [M, G, B, L] = await Promise.all([museItems(true), globalPool(), newsBoard(), fsReq("newsMuse/last").catch(() => null)]);
      const D = await newsDaily().catch(() => null);
      const last = L ? fromFs({ mapValue: { fields: L.fields || {} } }) : null;
      return res.status(200).json({
        지금: kst(Date.now()), 피비_마지막으로보낸시각: kst(M.at) || "아직 받은 적 없어요", 피비뉴스_쌓인개수: M.items.length,
        피비_마지막시도: last ? `${kst(last.at)} · ${last.status} · ${last.msg}${last.query ? "" : " (주소에 ?ingest=1 없음)"}${last.auth ? "" : " (토큰 머리글 없음)"}` : "우리 서버에 들어온 시도가 없어요 (주소를 확인해 주세요)",
        해외_마지막으로모은시각: kst(G.at), 해외뉴스_개수: G.items.length, 해외_출처: G.provider,
        순위_마지막계산: kst(B.at), 순위_AI: B.ai || "-", 화면에나오는_기사수: B.n, AI가_아직못본기사: B.pending || 0, 이미지있는_이야기: `${B.items.filter((x) => x.image).length} / ${B.items.length}`,
        데일리뉴스픽: D?.items?.length ? `${D.day} · ${D.items.map((x, i) => `${i + 1}. ${x.title}`).join(" / ")}` : "아직 없어요", 중요한순_10개: B.items.slice(0, 10).map((x, i) => `${i + 1}. [${x.score}점·${x.origin === "muse" ? "피비" : "해외"}·${x.topic || "-"}${x.related?.length ? `·관련 ${x.related.length}` : ""}] ${x.title}`),
        주제: (B.topics || []).slice(0, 12).map((t) => `${t.name}(${t.n})`).join(" · "),
      });
    } catch (e) { return res.status(200).json({ 오류: String(e.message).slice(0, 200) }); }
  }

  // 낱말 뉴스: 모아 둔 피비·해외 뉴스에서 찾기 (국내를 직접 검색하지 않음)
  if (req.query.q) {
    const q = String(req.query.q).slice(0, 30);
    if (!(await quota(req, "newsq", 60, 300))) return res.status(429).json({ items: [], error: "오늘 검색을 너무 많이 했어요. 내일 다시 해 주세요" });
    try {
      const B = await newsBoard();
      const words = [q, ...(PREF_QUERY[q] || "").split(/\s+/)].filter((w) => w.length >= 2);
      const items = B.items.filter((x) => words.some((w) => textOf(x).includes(w))).slice(0, full ? 15 : 3);
      cache(res, 600);
      return res.status(200).json({ items });
    } catch (e) { console.error(e); return res.status(200).json({ items: [], error: "뉴스를 불러오지 못했어요" }); }
  }

  if (req.query.interests && !(await quota(req, "news", 120, 600))) return res.status(429).json({ issues: [], forYou: [], global: [], error: "오늘은 너무 많이 불렀어요. 내일 다시 해 주세요" });
  const interests = String(req.query.interests || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
  try {
    const D = full ? await newsDaily().catch((e) => { console.error("daily", e.message); return null; }) : null;
    if (D?.items?.length) await addImages(D.items);
    const B = await newsBoard();
    const board = B.items;
    const muse = board.filter((x) => x.origin === "muse"), global = board.filter((x) => x.origin === "global");
    const want = full ? 20 : 3;
    // 5분마다 다시 (순위 자체는 30분마다·피비가 보내면 바로 바뀜). 오전 9시 30분을 넘겨 어제 뉴스픽이 남지 않게 그 시각까지만 재사용
    const left = Math.max(1, Math.floor((pickSlot().cut + 24 * 3600e3 - Date.now()) / 1000)), keep = Math.min(300, left);
    res.setHeader("Cache-Control", `s-maxage=${keep}, stale-while-revalidate=${Math.min(1200, left - keep)}`);
    res.status(200).json({
      board: full ? board : board.slice(0, 10), ...(full ? { daily: D?.items?.length ? D : null, cats: CATS } : {}), topics: (B.topics || []).slice(0, 12), boardAt: B.at, museCount: muse.length,
      issues: muse.slice(0, full ? 15 : 3), forYou: pickForYou(board, interests, want), global: global.slice(0, full ? 15 : 3),
      keywords: keywords(board), providers: ["피비(뮤즈 AI)", "GDELT·BBC·Guardian"],
    });
  } catch (e) {
    console.error(e);
    res.status(200).json({ board: [], issues: [], forYou: [], global: [], error: "뉴스를 불러오지 못했어요", why: String(e.message).slice(0, 80) });
  }
}

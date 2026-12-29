// 뉴스 API들이 같이 쓰는 도구. 파일명이 _로 시작해서 주소로 노출되지 않는다.
// 출처를 여러 곳으로 나눈다(한 곳이 막혀도 뉴스가 끊기지 않게): 정책브리핑 보도자료(api/_policy.js)
// · GDELT(전 세계 뉴스 목록, 무료 공개 데이터, 해외 뉴스) · NewsData.io(NEWSDATA_KEY가 있을 때만, 무료 등급 하루 200번).
// 모두 제목과 링크만 보여준다(본문 없음, 네이버·NewsData 결과는 AI 요약에 쓰지 않음).
import { fetchJson, adminReady, fsReq, fromFs, fsSet } from "./_util.js";

// 취향(선호) → 그 사람에게 의미 있는 뉴스 검색어
export const PREF_QUERY = {
  쇼핑: "소비 물가",
  여행: "환율 여행",
  음식: "외식 물가",
  자기계발: "청년 정책",
  저축: "예금 금리",
  부동산: "부동산 금리",
  취미: "소비 트렌드",
  // 돈 목표
  비상금: "예금 금리", "첫 투자": "ETF 투자", "내 집 마련": "청약 전세", "대출 갚기": "대출 금리",
  "여행 자금": "환율 여행", "취업·이직": "청년 취업", "노후·연금": "연금",
  // 관심 분야
  반도체: "반도체", "2차전지": "2차전지", AI: "인공지능", 바이오: "바이오", 자동차: "자동차 수출", "게임·엔터": "게임 엔터", "은행·금융": "은행 금융",
};

// 오늘의 키워드 후보 (제목에 많이 나온 순으로 3개)
const TERMS = [
  "기준금리", "금리", "환율", "FOMC", "연준", "금통위", "코스피", "코스닥", "반도체", "2차전지", "배터리", "AI",
  "부동산", "전세", "청약", "물가", "인플레이션", "관세", "수출", "유가", "달러", "엔화", "비트코인", "실적",
  "배당", "공모주", "IPO", "채권", "국채", "고용", "소비", "무역", "외국인", "공매도", "ETF", "가계부채", "트럼프",
];

const SOURCES = {
  "hankyung.com": "한국경제", "mk.co.kr": "매일경제", "yna.co.kr": "연합뉴스", "chosun.com": "조선일보",
  "joongang.co.kr": "중앙일보", "donga.com": "동아일보", "hani.co.kr": "한겨레", "khan.co.kr": "경향신문",
  "sedaily.com": "서울경제", "edaily.co.kr": "이데일리", "mt.co.kr": "머니투데이", "fnnews.com": "파이낸셜뉴스",
  "heraldcorp.com": "헤럴드경제", "asiae.co.kr": "아시아경제", "newsis.com": "뉴시스", "news1.kr": "뉴스1",
  "biz.chosun.com": "조선비즈", "kbs.co.kr": "KBS", "imbc.com": "MBC", "sbs.co.kr": "SBS", "ytn.co.kr": "YTN",
  "yonhapnewstv.co.kr": "연합뉴스TV", "nocutnews.co.kr": "노컷뉴스", "etnews.com": "전자신문", "bizwatch.co.kr": "비즈니스워치",
};

export function clean(s) {
  return hanjaKo(String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .trim());
}

// 제목에 자주 쓰는 한자를 한글로 (李대통령 → 이대통령, 美 연준 → 미 연준). 金은 金값·金리처럼 돈 이야기면 '금', 아니면 '김'
const HANJA = {
  李: "이", 尹: "윤", 文: "문", 朴: "박", 盧: "노", 崔: "최", 鄭: "정", 韓: "한", 美: "미", 中: "중", 日: "일", 北: "북", 南: "남",
  與: "여", 野: "야", 英: "영", 佛: "프", 獨: "독", 露: "러", 印: "인", 伊: "이", 靑: "청", 檢: "검", 警: "경", 軍: "군", 前: "전",
  現: "현", 新: "신", 株: "주", 銀: "은", 車: "차", 稅: "세", 對: "대", 反: "반", 親: "친", 非: "비", 故: "고", 黨: "당", 法: "법",
  女: "여", 男: "남", 核: "핵", 亞: "아", 歐: "구", 億: "억", 兆: "조", 萬: "만", 社: "사", 證: "증", 港: "항", 高: "고", 低: "저",
  大: "대", 小: "소", 上: "상", 下: "하", 年: "년", 月: "월", 重: "중", 輕: "경", 號: "호", 外: "외", 內: "내", 全: "전", 半: "반",
  總: "총", 長: "장", 官: "관", 國: "국", 民: "민", 政: "정", 府: "부", 會: "회", 議: "의", 院: "원", 線: "선", 市: "시", 道: "도",
};
export function hanjaKo(s) {
  return String(s || "")
    .replace(/金(?=\s?(값|리|융|시세|가격|투자|선물|ETF|펀드|거래|시장|보유|매입))/g, "금").replace(/金/g, "김")
    .replace(/[一-鿿]/g, (c) => HANJA[c] || c);
}

// 제목이 회사 이름뿐인 공지성 기사(「[인사] 삼성전자」 「[부고] …」 「[포토]」)는 홈 뉴스에서 뺀다
export function meaty(n) {
  const t = String(n?.title || "");
  if (/^\s*[\[【(]\s*(인사|부고|부음|포토|사진|화보|게시판|알림|모집|공고)\s*[\]】)]/.test(t)) return false;
  return t.replace(/\[[^\]]*\]|【[^】]*】/g, "").trim().length >= 10;
}

// 해외 뉴스(영어 제목)를 한국어로 옮긴다. 제미나이 무료 등급만 쓰고, 안 되면 영어 그대로. 같은 제목은 다시 묻지 않는다
const koCache = new Map();
export const translateState = { why: "" }; // 마지막 번역 실패 이유(확인용, 키 없음)
export async function translateTitles(items) {
  const todo = [...new Set(items.filter((a) => a.lang === "en" && !koCache.has(a.title)).map((a) => a.title))].slice(0, 15);
  if (todo.length && process.env.GEMINI_API_KEY) {
    try {
      const { generate } = await import("./_ai.js");
      // 제미나이 무료 등급은 사람이 몰리면 503(바빠요)을 자주 낸다 → 잠깐 쉬었다가 두 번 더
      const ask = (n) => generate({
        system: "영어 뉴스 제목을 자연스러운 한국어 뉴스 제목으로 옮긴다. 뜻만 옮기고 덧붙이거나 줄이지 않는다. 사람·회사 이름은 한국에서 흔히 쓰는 표기로.",
        text: todo.map((t, i) => `[${i}] ${t}`).join("\n"),
        schema: { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { i: { type: "integer" }, ko: { type: "string" } }, required: ["i", "ko"], additionalProperties: false } } }, required: ["items"], additionalProperties: false },
        schemaName: "titles", maxTokens: 1200, geminiOnly: true,
      }).catch(async (e) => {
        if (n >= 2 || !/(503|429|500)|UNAVAILABLE|high demand/i.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 1000 * (n + 1)));
        return ask(n + 1);
      });
      const out = await ask(0);
      for (const it of JSON.parse(out.text).items || []) {
        const ko = String(it.ko || "").trim();
        if (todo[it.i] && /[가-힣]/.test(ko)) koCache.set(todo[it.i], ko.slice(0, 200));
      }
      if (koCache.size > 500) koCache.delete(koCache.keys().next().value);
      translateState.why = "";
    } catch (e) { console.error("translate", e.message); translateState.why = String(e.message).slice(0, 160); }
  }
  return items.map((a) => (koCache.has(a.title) ? { ...a, title: koCache.get(a.title), orig: a.title, lang: "ko" } : a));
}

function source(url) {
  try {
    const host = new URL(url).hostname.replace(/^(www|m|news|biz)\./, "");
    const hit = Object.keys(SOURCES).find((d) => host === d || host.endsWith("." + d));
    return hit ? SOURCES[hit] : host;
  } catch {
    return "";
  }
}

// 국내 뉴스 검색은 NewsData(무료 등급, 하루 200번)로 한다. 네이버 뉴스 검색 API는 유료라 쓰지 않는다.
export function newsReady() { return !!process.env.NEWSDATA_KEY; }

// 출처 등급: 0 공식 기관(정부·한국은행 등) · 1 주요 언론(SOURCES) · 2 그 밖. 같은 등급 안에서는 원래 순서를 지킨다
const OFFICIAL = /(\.go\.kr|korea\.kr|bok\.or\.kr|fss\.or\.kr|kdi\.re\.kr|krx\.co\.kr)$/;
export function tier(it) {
  try {
    const host = new URL(it.url).hostname;
    if (OFFICIAL.test(host)) return 0;
    return Object.keys(SOURCES).some((d) => host === d || host.endsWith("." + d)) ? 1 : 2;
  } catch { return 2; }
}
export function byTrust(items) {
  return items.map((it, i) => ({ it, i, t: tier(it) })).sort((a, b) => a.t - b.t || a.i - b.i).map((x) => x.it);
}

// 거의 같은 제목(같은 사건을 여러 언론이 쓴 것) 걸러내기
export function dedupe(items) {
  const out = [];
  const key = (t) => t.replace(/[^가-힣A-Za-z0-9]/g, "").slice(0, 14);
  const seen = new Set();
  for (const it of items) {
    const k = key(it.title);
    if (!it.title || seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

export function keywords(items) {
  const count = new Map();
  for (const { title } of items) {
    for (const t of TERMS) if (title.includes(t)) count.set(t, (count.get(t) || 0) + 1);
  }
  // '기준금리'가 잡히면 '금리'는 빼는 식으로 겹치는 단어 정리
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  const picked = [];
  for (const t of ranked) {
    if (picked.some((p) => p.includes(t) || t.includes(p))) continue;
    picked.push(t);
    if (picked.length === 3) break;
  }
  return picked;
}

export function searchUrl(q) {
  return `https://search.naver.com/search.naver?where=news&query=${encodeURIComponent(q)}`;
}


// ── 해외 뉴스: GDELT DOC API (https://api.gdeltproject.org, 무료·키 없음). 5초에 한 번만 부를 수 있어서 1시간 재사용과 함께 쓴다 ──
const GLOBAL = { "reuters.com": "Reuters", "apnews.com": "AP", "cnbc.com": "CNBC", "bbc.com": "BBC", "bbc.co.uk": "BBC", "ft.com": "Financial Times",
  "bloomberg.com": "Bloomberg", "wsj.com": "WSJ", "nytimes.com": "New York Times", "theguardian.com": "Guardian", "economist.com": "Economist", "aljazeera.com": "Al Jazeera" };
export async function gdelt(max = 10) {
  const q = `(economy OR stocks OR markets OR "interest rates" OR tariffs OR inflation) sourcelang:english (${Object.keys(GLOBAL).map((d) => `domain:${d}`).join(" OR ")})`;
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=artlist&maxrecords=${Math.max(max * 2, 10)}&format=json&timespan=2d&sort=hybridrel`;
  const r = await fetch(url, { signal: AbortSignal.timeout(4000) }); // 오래 기다리지 않고 BBC로 넘어간다
  const t = (await r.text()).trim();
  if (!t.startsWith("{")) throw new Error(`gdelt ${t.slice(0, 60)}`);
  const seen = new Set();
  return (JSON.parse(t).articles || []).filter((a) => a.title && a.url).map((a) => {
    const d = String(a.seendate || "");
    const at = d.length >= 15 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:00Z` : new Date().toISOString();
    const host = String(a.domain || "").replace(/^www\./, "");
    return { title: clean(a.title), url: a.url, source: GLOBAL[host] || host, at, lang: "en" };
  }).filter((a) => { const k = a.title.slice(0, 30); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}

// ── 국내 뉴스: NewsData.io (NEWSDATA_KEY가 있을 때만, 무료 등급 하루 200번) ──
// q를 주면 그 낱말로 찾고(나를 위한 뉴스·키워드·종목 뉴스), 없으면 국내 경제 최신 뉴스.
// 하루 횟수를 아끼려고 이 서버가 결과를 기억한다(낱말 검색 3시간, 경제 최신 30분). 실패하면 기억해 둔 것을 쓴다
const ndCache = new Map();
const ndItems = (j) => (j.results || []).filter((a) => a.title && a.link).map((a) => ({ title: clean(a.title), url: a.link, source: source(a.link) || a.source_name || a.source_id || "", at: new Date(a.pubDate ? a.pubDate.replace(" ", "T") + "Z" : Date.now()).toISOString() }));
const ndUrl = (q, page) => `https://newsdata.io/api/1/latest?apikey=${encodeURIComponent(process.env.NEWSDATA_KEY)}&country=kr&language=ko${q ? `&q=${encodeURIComponent(q)}` : "&category=business"}${page ? `&page=${encodeURIComponent(page)}` : ""}`;
export async function newsdata(q) {
  if (!process.env.NEWSDATA_KEY) return [];
  if (!q && adminReady()) { try { return await newsPool(); } catch (e) { console.error("newsPool", e.message); } } // 하루치 모아 두기가 안 되면 예전처럼
  const key = q || "", hit = ndCache.get(key), ttl = q ? 3 * 3600e3 : 1800e3;
  if (hit && Date.now() - hit.at < ttl) return hit.items;
  try {
    const items = ndItems(await fetchJson(ndUrl(q), {}, 8000));
    if (items.length) { ndCache.set(key, { at: Date.now(), items }); if (ndCache.size > 300) ndCache.delete(ndCache.keys().next().value); }
    return items.length ? items : hit?.items || [];
  } catch (e) {
    if (hit) return hit.items;
    throw e;
  }
}

// 시장 전체를 흔드는 소식(정부 대책·증시·금리·환율)을 따로 한 번 더 찾는다. '경제 최신'만 보면 한 곳이 찍어내는 기사에 묻힐 수 있어서
const MARKET_Q = "증시 OR 코스피 OR 금리 OR 환율 OR 정부 대책";
// GDELT 한국어 기사 (https://api.gdeltproject.org, 무료 공개 데이터, 제목·링크만). 여러 언론사를 넓게 봐서 큰 화제를 놓치지 않게
async function gdeltKo(retry = true) {
  const q = "(증시 OR 코스피 OR 금리 OR 환율 OR 경제 OR 금융) sourcelang:korean";
  const r = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=artlist&maxrecords=75&format=json&timespan=1d&sort=hybridrel`, { signal: AbortSignal.timeout(6000) });
  const t = (await r.text()).trim();
  if (!t.startsWith("{")) { // 5초에 한 번 제한(해외 뉴스와 겹칠 때) → 6초 쉬고 한 번 더
    if (retry) { await new Promise((ok) => setTimeout(ok, 6000)); return gdeltKo(false); }
    throw new Error(`gdelt ko ${t.slice(0, 60)}`);
  }
  return (JSON.parse(t).articles || []).filter((a) => a.title && a.url && /[가-힣]/.test(a.title)).map((a) => {
    const d = String(a.seendate || "");
    const at = d.length >= 15 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:00Z` : new Date().toISOString();
    return { title: clean(a.title), url: a.url, source: source(a.url) || String(a.domain || ""), at };
  });
}

// 주요 언론사 경제 RSS (언론사가 제목·링크를 퍼 가라고 공개한 목록, 무료·키 없음). 제목·링크만 쓰고 본문·요약은 안 쓴다.
// 주소가 바뀌거나 막힌 곳은 조용히 빼고 나머지로 (한 곳이 실패해도 괜찮게)
const RSS_KO = [
  ["연합뉴스", "https://www.yna.co.kr/rss/economy.xml"],
  ["한국경제", "https://www.hankyung.com/feed/economy"],
  ["한국경제", "https://www.hankyung.com/feed/finance"],
  ["매일경제", "https://www.mk.co.kr/rss/30100041/"],
  ["동아일보", "https://rss.donga.com/economy.xml"],
  ["경향신문", "https://www.khan.co.kr/rss/rssdata/economy_news.xml"],
  ["한겨레", "https://www.hani.co.kr/rss/economy/"],
  ["SBS", "https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=02"],
  ["조선일보", "https://www.chosun.com/arc/outboundfeeds/rss/category/economy/?outputType=xml"],
];
async function rssOne([name, url]) {
  const r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { "User-Agent": "Mozilla/5.0 (news reader)" } });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  const xml = await r.text();
  const pick = (b, tag) => (b.match(new RegExp(String.raw`<${tag}[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?</${tag}>`)) || [])[1] || "";
  return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].map((m) => {
    const at = Date.parse(pick(m[1], "pubDate") || pick(m[1], "dc:date"));
    return { title: clean(pick(m[1], "title")), url: pick(m[1], "link").trim(), source: name, at: new Date(Number.isFinite(at) ? at : Date.now()).toISOString() };
  }).filter((a) => a.title && /^https?:/.test(a.url) && /[가-힣]/.test(a.title)).slice(0, 40);
}
export async function rssKo() {
  const all = await Promise.all(RSS_KO.map((f) => rssOne(f).catch((e) => { console.error("rss", e.message); return []; })));
  return all.flat();
}

// ── 국내 경제 최신 뉴스 하루치 모아 두기 (Firestore newsPool/kr) ──
// 1시간에 한 번만 새로 받아(NewsData 3번 + GDELT 한국어 1번 + 언론사 경제 RSS 9곳) 최근 24시간치와 합친다 → NewsData 하루 약 72번.
// 한 번에 10개만 보면 아침에 쏟아진 큰 화제(예: 증안펀드)가 점심엔 사라지므로, 하루치 제목 전체로 화제 점수를 매기기 위함.
// 제목·링크·출처·시간만 저장한다(본문 없음).
const POOL_DOC = "newsPool/kr", POOL_EVERY = 3600e3, POOL_KEEP = 24 * 3600e3, POOL_MAX = 800;
let poolMem = null, poolInfo = null;
export function poolState() { return { mem: poolMem ? { fetchedAt: poolMem.fetchedAt, n: poolMem.items.length } : null, last: poolInfo }; } // { at: 이 서버가 읽은 시각, fetchedAt, items }
export async function newsPool() {
  if (poolMem && Date.now() - poolMem.at < 5 * 60e3 && Date.now() - poolMem.fetchedAt < POOL_EVERY) return poolMem.items;
  const doc = await fsReq(POOL_DOC);
  const f = doc ? fromFs({ mapValue: { fields: doc.fields || {} } }) : {};
  let items = []; try { items = JSON.parse(f.items || "[]"); } catch {}
  let fetchedAt = Number(f.fetchedAt) || 0;
  if (Date.now() - fetchedAt >= POOL_EVERY || !items.length) {
    const got = [];
    // ① NewsData 경제 최신 2쪽 ② NewsData 시장 전체 낱말 검색 1번 ③ GDELT 한국어 경제 기사(무료·키 없음, 여러 언론사) → 한 시간에 NewsData 3번(하루 약 72번)
    await Promise.all([
      fetchJson(ndUrl(""), {}, 8000).then(async (j1) => {
        got.push(...ndItems(j1).map((x) => ({ ...x, via: "NewsData" })));
        if (j1.nextPage) got.push(...ndItems(await fetchJson(ndUrl("", j1.nextPage), {}, 8000).catch(() => ({}))).map((x) => ({ ...x, via: "NewsData" })));
      }).catch((e) => console.error("newsdata pool", e.message)),
      fetchJson(ndUrl(MARKET_Q), {}, 8000).then((j) => got.push(...ndItems(j).map((x) => ({ ...x, via: "NewsData 시장" })))).catch((e) => console.error("newsdata market", e.message)),
      gdeltKo().then((l) => got.push(...l.map((x) => ({ ...x, via: "GDELT" })))).catch((e) => console.error("gdelt ko", e.message)),
      rssKo().then((l) => got.push(...l.map((x) => ({ ...x, via: "RSS " + x.source })))), // ④ 주요 언론사 경제 RSS
    ]);
    if (got.length) {
      const now = Date.now(), byUrl = new Map(items.map((it) => [it.url, it]));
      for (const it of got) if (!byUrl.has(it.url)) byUrl.set(it.url, { ...it, seen: now });
      items = [...byUrl.values()].filter((it) => now - (it.seen || Date.parse(it.at) || 0) < POOL_KEEP)
        .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, POOL_MAX);
      fetchedAt = now;
      const bySrc = {}; for (const it of got) bySrc[it.via || "기타"] = (bySrc[it.via || "기타"] || 0) + 1;
      poolInfo = { fetchedAt: now, got: got.length, bySrc };
      await fsSet(POOL_DOC, { items: JSON.stringify(items), fetchedAt, n: items.length, info: JSON.stringify(poolInfo) }).catch((e) => console.error("pool save", e.message));
    } else if (!items.length) throw new Error("newsdata 빈 결과");
  }
  poolMem = { at: Date.now(), fetchedAt, items };
  return items;
}

// GDELT가 막히면(5초 제한 때문에 자주 429) BBC 경제 RSS로 대신한다 (제목·링크만, 출처 BBC 표시)
export async function bbc(max = 10) {
  const r = await fetch("https://feeds.bbci.co.uk/news/business/rss.xml", { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`bbc ${r.status}`);
  const xml = await r.text();
  const pick = (b, tag) => (b.match(new RegExp(String.raw`<${tag}>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?</${tag}>`)) || [])[1] || "";
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({ title: clean(pick(m[1], "title")), url: pick(m[1], "link").trim(), source: "BBC", at: new Date(pick(m[1], "pubDate") || Date.now()).toISOString(), lang: "en" }))
    .filter((a) => a.title && a.url).slice(0, max);
}
// 해외 뉴스: GDELT 먼저, 안 되면 BBC → { items, provider }
export async function globalNews(max = 10) {
  try { const items = await gdelt(max); if (items.length) return { items, provider: "GDELT" }; } catch (e) { console.error("gdelt", e.message); }
  return { items: await bbc(max), provider: "BBC" };
}

// ═════════════════ 뉴스 탭 (2026-12): 국내 = 피비(사용자의 뮤즈 AI)가 보내 주는 뉴스, 해외 = 서버가 1시간마다 모음 ═════════════════
// 국내 뉴스는 이 서버가 직접 모으지 않는다(사용자 요청). 피비가 POST /api/news?ingest=1 로 보낸 것을 Firestore newsMuse/kr에 48시간치 쌓는다.
// 해외 뉴스는 GDELT(막히면 BBC)를 1시간에 한 번 받아 제목을 한국어로 옮겨 newsGlobal/pool에 24시간치.
// 30분에 한 번(또는 피비가 새로 보냈을 때) 둘을 합쳐 제미나이가 중요한 순서와 한두 문장 해설을 매겨 newsBoard/current에 둔다.
const MUSE_DOC = "newsMuse/kr", GLOBAL_DOC = "newsGlobal/pool", BOARD_DOC = "newsBoard/current";
const readDoc = async (path) => { const d = await fsReq(path); return d ? fromFs({ mapValue: { fields: d.fields || {} } }) : {}; };
const parseList = (s) => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const httpUrl = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

// 피비가 보낸 뉴스 받기 → { saved, total }
export async function museIngest(raw) {
  const list = (Array.isArray(raw) ? raw : [raw]).slice(0, 50).map((x) => ({
    title: clean(x?.title).slice(0, 200), url: httpUrl(x?.url || x?.link), source: clean(x?.source || x?.press || "").slice(0, 40) || "",
    summary: clean(x?.summary || x?.description || "").slice(0, 600),
    at: new Date(Number.isFinite(Date.parse(x?.publishedAt || x?.at)) ? Date.parse(x.publishedAt || x.at) : Date.now()).toISOString(),
  })).filter((x) => x.title && x.url).map((x) => ({ ...x, source: x.source || source(x.url), got: Date.now(), origin: "muse" }));
  const f = await readDoc(MUSE_DOC);
  const byUrl = new Map(parseList(f.items).map((x) => [x.url, x]));
  let saved = 0;
  for (const it of list) { if (!byUrl.has(it.url)) saved++; byUrl.set(it.url, { ...byUrl.get(it.url), ...it }); }
  const items = [...byUrl.values()].filter((x) => Date.now() - (x.got || 0) < 48 * 3600e3).sort((a, b) => b.got - a.got).slice(0, 300);
  await fsSet(MUSE_DOC, { items: JSON.stringify(items), at: Date.now(), n: items.length });
  museMem = null;
  return { saved, total: items.length, ignored: (Array.isArray(raw) ? raw.length : 1) - list.length };
}
let museMem = null;
export async function museItems(fresh = false) {
  if (!fresh && museMem && Date.now() - museMem.read < 15e3) return museMem;
  const f = await readDoc(MUSE_DOC);
  museMem = { read: Date.now(), at: Number(f.at) || 0, items: parseList(f.items) };
  return museMem;
}

// 해외 뉴스 모아 두기 (1시간에 한 번 새로)
let globalMem = null;
export async function globalPool() {
  if (globalMem && Date.now() - globalMem.read < 5 * 60e3 && Date.now() - globalMem.at < 3600e3) return globalMem;
  const f = await readDoc(GLOBAL_DOC);
  let items = parseList(f.items), at = Number(f.at) || 0, provider = f.provider || "";
  if (Date.now() - at >= 3600e3 || !items.length) {
    try {
      const g = await globalNews(40);
      const ko = [];
      for (let i = 0; i < g.items.length; i += 15) ko.push(...(await translateTitles(g.items.slice(i, i + 15)))); // 한 번에 15개씩 전부 한국어로
      const now = Date.now(), byUrl = new Map(items.map((x) => [x.url, x]));
      for (const it of ko) if (!byUrl.has(it.url) || (byUrl.get(it.url).lang === "en" && it.lang !== "en")) byUrl.set(it.url, { ...it, got: byUrl.get(it.url)?.got || now, origin: "global" });
      items = [...byUrl.values()].filter((x) => now - (x.got || 0) < 24 * 3600e3).sort((a, b) => b.got - a.got).slice(0, 200);
      at = now; provider = g.provider;
      await fsSet(GLOBAL_DOC, { items: JSON.stringify(items), at, provider, n: items.length });
    } catch (e) { console.error("global pool", e.message); }
  }
  globalMem = { read: Date.now(), at, provider, items };
  return globalMem;
}

// 중요도 순서 + 해설 (30분에 한 번, 피비가 새로 보냈으면 바로)
const BOARD_SCHEMA = { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: { type: "object", additionalProperties: false, required: ["i", "score", "why", "topic", "story"],
  properties: { i: { type: "integer" }, score: { type: "integer", description: "중요도 1~10" },
    topic: { type: "string", description: "큰 주제 이름 2~8자 (같은 흐름의 뉴스는 반드시 똑같은 이름. 예: 쿠바 전쟁, 트럼프 관세, 증안펀드, 가계대출 금리)" },
    story: { type: "string", description: "구체적인 사건 이름 4~16자 (같은 사건을 다룬 기사는 반드시 똑같은 이름. 예: 호르무즈 해협 봉쇄, 증안펀드 10조 투입 결정)" }, why: { type: "string", description: "2030에게 이 뉴스가 왜 중요한지 1~2문장 해설(존댓말, 쉬운 말, 기사에 없는 숫자 금지)" } } } } } };
let boardMem = null, boardBusy = null;
export async function newsBoard(force = false) {
  if (!force && boardMem && Date.now() - boardMem.read < 60e3) return boardMem;
  const [B, M] = await Promise.all([readDoc(BOARD_DOC), museItems()]);
  const old = { at: Number(B.at) || 0, museAt: Number(B.museAt) || 0, items: parseList(B.items), topics: parseList(B.topics), ai: B.ai || "" };
  if (!force && old.items.length && Date.now() - old.at < 30 * 60e3 && old.museAt >= M.at) { boardMem = { ...old, read: Date.now() }; return boardMem; }
  if (boardBusy) return boardBusy;
  boardBusy = (async () => {
    const G = await globalPool().catch(() => ({ items: [] }));
    const muse = M.items.filter((x) => Date.now() - (x.got || 0) < 36 * 3600e3).slice(0, 60);
    const glob = G.items.slice(0, 30);
    const cands = [...muse, ...glob];
    let ranked = cands.map((it, i) => ({ ...it, score: it.origin === "muse" ? 5 : 4, why: "" })); // AI가 안 되면 피비 뉴스 먼저, 최신 순
    let ai = "";
    if (cands.length && (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY)) {
      try {
        const { generate } = await import("./_ai.js");
        const text = cands.map((it, i) => `[${i}] (${it.origin === "muse" ? "국내" : "해외"} · ${it.source || ""}) ${it.title}${it.summary ? ` — ${it.summary.slice(0, 300)}` : ""}`).join("\n");
        const out = await generate({ system: `너는 2030 대학생·사회초년생을 위한 경제 뉴스 편집자야. 아래 뉴스마다 중요도(1~10)와 해설을 매겨.
- 중요도: 나라 경제·시장 전체·많은 사람의 돈(금리·환율·물가·증시·세금·집값·일자리)에 영향이 클수록, 정부의 새 정책·대책일수록, 여러 곳이 같은 일을 다룰수록 높게. 해외 증권사 목표가·특징주·광고성·연예 기사는 낮게.
- topic(큰 주제)과 story(구체 사건)를 붙여. 같은 흐름(예: 쿠바 전쟁과 호르무즈 해협·유가 영향)은 같은 topic, 같은 사건을 다룬 기사끼리는 같은 story 이름을 글자 하나 다르지 않게 똑같이 써. 국내·해외 기사라도 같은 사건이면 같은 이름.
- 중요도는 사건(story) 기준으로 매겨: 같은 story의 기사들은 같은 점수.
- 해설(why): 무슨 일인지와 '나에게 어떤 의미인지'를 1~2문장, 존댓말·쉬운 말로. 제목·요약에 없는 숫자나 사실은 쓰지 마. 투자 권유(사라/팔아라)는 하지 마.
- 모든 번호에 답해.`, text, schema: BOARD_SCHEMA, schemaName: "board", maxTokens: 8000, geminiOnly: true });
        const got = new Map((JSON.parse(out.text).items || []).map((x) => [x.i, x]));
        ranked = cands.map((it, i) => ({ ...it, score: Math.max(1, Math.min(10, Number(got.get(i)?.score) || 3)), why: String(got.get(i)?.why || "").slice(0, 240),
          topic: String(got.get(i)?.topic || "").trim().slice(0, 16), story: String(got.get(i)?.story || "").trim().slice(0, 30) }));
        ai = out.ai;
      } catch (e) { console.error("board ai", e.message); ai = "실패: " + String(e.message).slice(0, 120); }
    }
    ranked.sort((a, b) => b.score - a.score || (b.got || 0) - (a.got || 0));
    // 묶기: 같은 사건(story)은 기사 하나만 보여 주고 나머지는 related로. 큰 주제(topic)는 탭과 「중요한 순」의 '한 주제 하나'에 쓴다.
    // AI가 이름을 못 붙였거나 실패했으면 낱말로: 화제 낱말 2개 이상 겹치거나 중심 낱말이 같으면 같은 사건, 중심 낱말을 주제로
    const { topicDf, sameStory, centralWord } = await import("./_policy.js");
    const df = topicDf(ranked), key = (x) => String(x || "").replace(/[\s·,.'"‘’“”()\[\]-]/g, "");
    const stories = [];
    for (const it of ranked) {
      const st = stories.find((g) => (it.story && key(g.story) === key(it.story)) || sameStory(g.items[0], it, df));
      if (st) st.items.push(it);
      else stories.push({ story: it.story || it.title.slice(0, 16), topic: it.topic || centralWord(it, df) || "기타", items: [it] });
    }
    const slim = ({ title, url, source, at, origin, orig }) => ({ title, url, source, at, origin, orig });
    const items = stories.map((g) => {
      const its = [...g.items].sort((a, b) => b.score - a.score || (a.origin === "muse" ? -1 : 0) - (b.origin === "muse" ? -1 : 0) || (b.got || 0) - (a.got || 0));
      const r = its[0];
      return { title: r.title, url: r.url, source: r.source, summary: r.summary, at: r.at, origin: r.origin, orig: r.orig, why: r.why, score: Math.max(...its.map((x) => x.score)),
        topic: g.topic, story: g.story, related: its.slice(1, 12).map(slim) };
    }).sort((a, b) => b.score - a.score || b.related.length - a.related.length);
    // 주제 목록(탭): 같은 주제 이름끼리 묶어 기사 수·가장 높은 점수
    const T = new Map();
    for (const it of items) { const k = key(it.topic); const t = T.get(k) || { name: it.topic, n: 0, stories: 0, score: 0 }; t.n += 1 + it.related.length; t.stories++; t.score = Math.max(t.score, it.score); T.set(k, t); }
    const topics = [...T.values()].sort((a, b) => b.score - a.score || b.n - a.n);
    const board = { at: Date.now(), museAt: M.at, ai, topics, items: items.slice(0, 60) };
    await fsSet(BOARD_DOC, { ...board, items: JSON.stringify(board.items), topics: JSON.stringify(topics) }).catch((e) => console.error("board save", e.message));
    boardMem = { ...board, read: Date.now() };
    return boardMem;
  })().finally(() => { boardBusy = null; });
  return boardBusy;
}

/* JobRadar India — static edition. Data: data/jobs.json (+ data/jobs/<id>.json), rebuilt once a day by GitHub Actions. */
"use strict";

const PAGE_SIZE = 30;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: marks just won't persist */ } },
};

// ---------- text search (mirrors the backend: whole words, plurals, abbreviations, city words) ----------
const MERGES = [[/\bfront[\s-]+end\b/g, "frontend"], [/\bback[\s-]+end\b/g, "backend"], [/\bfull[\s-]+stack\b/g, "fullstack"],
  [/\bdev[\s-]+ops\b/g, "devops"], [/\bpre[\s-]+sales?\b/g, "presales"], [/\bml[\s-]+ops\b/g, "mlops"], [/\bgen[\s-]+ai\b/g, "genai"],
  [/\bnode[\s.-]*js\b/g, "nodejs"], [/\breact[\s.-]*js\b/g, "react"], [/\bnext[\s.-]*js\b/g, "nextjs"], [/\bc\+\+/g, "cplusplus"], [/\bc#/g, "csharp"]];
const KEEP_S = new Set(["sales", "analytics", "devops", "mlops", "aws", "kubernetes", "ios", "news", "status", "business", "logistics", "operations", "economics", "graphics", "process", "access", "class", "less", "systems", "services"]);
const ABBR = { pm: ["product manager", "pm"], apm: ["associate product manager", "apm"], tpm: ["technical program manager", "technical product manager", "tpm"],
  qa: ["qa", "quality assurance", "test", "sdet", "quality engineer"], sde: ["sde", "software development engineer", "software engineer"], swe: ["software engineer", "swe"],
  ml: ["ml", "machine learning"], ai: ["ai", "artificial intelligence", "genai"], sre: ["sre", "site reliability"], fe: ["frontend"], be: ["backend"],
  fde: ["forward deployed", "fde"], ds: ["data scientist", "data science"], da: ["data analyst"], ba: ["business analyst"], se: ["solution engineer", "software engineer", "sales engineer"],
  sa: ["solution architect"], tam: ["technical account manager", "tam"], csm: ["customer success manager", "csm"], dev: ["developer", "dev", "engineer"],
  engineer: ["engineer", "developer"], developer: ["developer", "engineer"], presales: ["presales", "solution engineer", "sales engineer", "solution consultant"],
  fresher: ["fresher", "graduate", "entry level", "intern", "new grad"], intern: ["intern", "internship"] };
const STOP = new Set(["job", "jobs", "in", "at", "for", "role", "roles", "opening", "openings", "hiring", "the", "a", "an", "and", "with", "of", "to", "position", "positions", "vacancy", "near", "me", "india", "company"]);
const CITY_ALIAS = { bangalore: "Bengaluru", bengaluru: "Bengaluru", blr: "Bengaluru", whitefield: "Bengaluru", hyderabad: "Hyderabad", secunderabad: "Hyderabad",
  pune: "Pune", hinjawadi: "Pune", chennai: "Chennai", mumbai: "Mumbai", bombay: "Mumbai", gurgaon: "Gurugram", gurugram: "Gurugram", noida: "Noida",
  delhi: "Delhi", ncr: "Delhi", kolkata: "Kolkata", ahmedabad: "Ahmedabad", kochi: "Kochi", jaipur: "Jaipur", coimbatore: "Coimbatore", chandigarh: "Chandigarh", indore: "Indore" };
const stem = (t) => (KEEP_S.has(t) || t.length <= 3 ? t : t.endsWith("ies") && t.length > 4 ? t.slice(0, -3) + "y" : t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
function tokens(text) {
  let t = String(text || "").toLowerCase();
  for (const [rx, rep] of MERGES) t = t.replace(rx, rep);
  return t.replace(/[^a-z0-9+#]+/g, " ").split(" ").filter(Boolean).map(stem);
}
const norm = (text) => { const tk = tokens(text); return tk.length ? ` ${tk.join(" ")} ` : " "; };
// typo correction against the vocabulary of job titles/companies/skills (like the backend's fuzzy ratio >= 80)
let VOCAB = null;
function similarity(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 2));
    prev = cur;
  }
  return 1 - prev[n] / (m + n); // indel-style ratio, same scale as rapidfuzz.fuzz.ratio
}
function correct(tk) {
  if (!VOCAB || VOCAB.has(tk) || ABBR[tk] || tk.length < 4 || /^\d+$/.test(tk)) return tk;
  let best = tk, score = 0.8;
  for (const w of VOCAB) { if (Math.abs(w.length - tk.length) > 3) continue; const r = similarity(tk, w); if (r > score) { score = r; best = w; } }
  return best;
}
function parseQuery(q) {
  const out = { terms: [], cities: [], remote: false, phrase: "", corrected: null };
  const kept = [];
  for (const tk of tokens(q)) {
    if (CITY_ALIAS[tk]) { if (!out.cities.includes(CITY_ALIAS[tk])) out.cities.push(CITY_ALIAS[tk]); continue; }
    if (tk === "remote") { out.remote = true; continue; }
    if (STOP.has(tk)) continue;
    const fixed = correct(tk);
    if (fixed !== tk) out.corrected = true;
    kept.push(fixed);
  }
  if (out.corrected) out.corrected = [...kept, ...out.cities].join(" ");
  out.terms = kept.map((w) => ({ w, alts: (ABBR[w] || [w]).map((a) => norm(a).trim()) }));
  out.phrase = kept.join(" ");
  return out;
}
const hasWord = (hay, alt) => hay.includes(` ${alt} `) || (alt.length >= 5 && !alt.includes(" ") && hay.includes(` ${alt}`));

// ---------- state <-> URL ----------
const KEYS = ["q", "country", "where", "role", "city", "exp", "posted", "salary", "sort", "wm", "unspec", "disclosed", "hideunk", "company", "direct", "verified", "etype", "sen", "fit", "view", "page", "job"];

// ---------- people: a tab per person listing only jobs where their shortlist chance looks high ----------
// The fit itself is computed at export time by backend/app/services/candidates.py (job row key = person key).
const PEOPLE = {
  sanjana: {
    name: "Sanjana Sharma",
    facts: "B.Tech Computer Science, IGDTUW (2025) · Platform Developer at Cognizant since Jul 2025 · SAP ABAP (RICEF, DDIC, ALV, Open SQL, SE38/SE11) · Java, Python, SQL · Selenium, REST Assured, Postman, Jenkins · OpenAI GPT / GenAI API project · ML (scikit-learn)",
    targets: ["SAP ABAP developer (her first choice, listed first)", "SDET / QA automation", "Entry-level software engineer", "AI / GenAI engineer", "Data analyst / data science", "Solutions / implementation engineer"],
    hidden: ["lead, staff, manager and architect titles; “Senior” titles unless the description asks at most about 2 years (then shown as a good chance)", "jobs asking 3+ years (4+ for QA and SAP ABAP, her core skills), including asks written only in the description", "titles naming only tech she hasn't used (.NET, Go, Salesforce, Power BI…)", "SAP functional consulting (SD, MM, PP, FICO, IBP, EWM)", "mobile, hardware, embedded and networking roles", "internships, AI-rater and freelance gigs", "jobs abroad that need visa sponsorship", "non-tech roles (product, sales, HR, design, operations)"],
    searches: ["SAP ABAP Developer", "SDET", "QA Automation Engineer", "Associate Software Engineer", "AI Engineer"],
    // SAP is her first choice; most junior SAP openings (SAP Labs, SAP partners, IT services firms) are posted on these
    // sites rather than on the company feeds JobRadar reads, so the SAP filter links to them (opened by you, never fetched)
    sapSearches: ["SAP ABAP Developer", "SAP ABAP Consultant", "ABAP on HANA", "SAP Technical Consultant", "SAP ABAP Fresher"],
    // where SAP jobs are posted: links you open yourself (JobRadar never fetches these pages); checked to load on 2026-12-04
    sapSites: [
      ["SAP itself (SAP Labs India)", [
        ["ABAP jobs in India", "https://jobs.sap.com/go/ABAP-Jobs-in-India/889801/"],
        ["Developer jobs in India", "https://jobs.sap.com/go/Developer-Jobs-in-India/865701/"],
        ["ERP jobs in India", "https://jobs.sap.com/go/ERP-Jobs-in-India/868901/"],
        ["Consultant jobs in India", "https://jobs.sap.com/go/Consultant-Jobs-in-India/893301/"],
      ]],
      ["SAP consulting & IT services firms (large SAP practices)", [
        ["Accenture", "https://www.accenture.com/in-en/careers/jobsearch?jk=SAP%20ABAP"],
        ["Capgemini", "https://www.capgemini.com/in-en/careers/join-capgemini/job-search/?search_term=SAP%20ABAP"],
        ["Deloitte India", "https://www.deloitte.com/in/en/careers.html"],
        ["EY", "https://careers.ey.com/ey/search/?q=SAP+ABAP&locationsearch=India"],
        ["KPMG India", "https://kpmg.com/in/en/careers.html"],
        ["PwC India", "https://www.pwc.in/careers.html"],
        ["IBM", "https://www.ibm.com/careers/search?q=SAP%20ABAP"],
        ["NTT DATA Business Solutions", "https://careers.nttdata-solutions.com/search/?q=ABAP"],
        ["Infosys", "https://career.infosys.com/joblist"],
        ["TCS", "https://www.tcs.com/careers/india"],
        ["Wipro", "https://careers.wipro.com/search/?q=SAP+ABAP"],
        ["HCLTech", "https://careers.hcltech.com/search/?q=SAP+ABAP"],
        ["Cognizant", "https://careers.cognizant.com/in/en/search-results?keywords=SAP%20ABAP"],
        ["Tech Mahindra", "https://careers.techmahindra.com/Currentopportunity.aspx"],
        ["LTIMindtree", "https://www.ltimindtree.com/careers/"],
        ["EPAM", "https://www.epam.com/careers/job-listings?query=SAP%20ABAP&country=India"],
        ["Westernacher", "https://jobs.eu.lever.co/westernacher"],
      ]],
      ["Job sites (search: SAP ABAP)", [
        ["Naukri", "https://www.naukri.com/sap-abap-developer-jobs?k=sap%20abap%20developer&experience=1&jobAge=15"],
        ["LinkedIn", "https://www.linkedin.com/jobs/search/?keywords=SAP%20ABAP&location=India&f_E=2%2C3&f_TPR=r1814400"],
        ["Foundit", "https://www.foundit.in/srp/results?query=SAP%20ABAP%20Developer&locations=India"],
        ["Indeed", "https://in.indeed.com/jobs?q=SAP+ABAP+Developer&l=India&fromage=14"],
        ["Shine", "https://www.shine.com/job-search/sap-abap-developer-jobs"],
        ["TimesJobs", "https://www.timesjobs.com/job-search?txtKeywords=sap+abap"],
        ["Hirist", "https://www.hirist.com/k/sap-abap-jobs"],
        ["Instahyre", "https://www.instahyre.com/search-jobs/?q=sap%20abap"],
      ]],
    ],
  },
};
const person = () => (S.view && PEOPLE[S.view] ? S.view : null);
const FRESH_DAYS = 21; // a person's tab lists only jobs posted in the last 3 weeks (same rule as candidates.MAX_AGE_DAYS)
// scored at export AND still fresh now: a 12-hour-old snapshot must not keep a job that has since passed 21 days
const ageDays = (t) => Math.floor(Date.now() / 864e5) - Math.floor(t / 864e5); // whole UTC days, as the export counts them
const pick = (j, who) => j[who] && j._t != null && ageDays(j._t) <= FRESH_DAYS && j.status !== "closed";
let S = {};
function readURL() { const p = new URLSearchParams(location.search); S = {}; for (const k of KEYS) if (p.get(k)) S[k] = p.get(k); }
function writeURL(push) {
  const p = new URLSearchParams();
  for (const k of KEYS) if (S[k]) p.set(k, S[k]);
  const url = `${location.pathname}${p.toString() ? "?" + p : ""}`;
  push ? history.pushState(null, "", url) : history.replaceState(null, "", url);
}
function set(patch, opts = {}) {
  Object.assign(S, patch);
  for (const k of Object.keys(S)) if (S[k] === "" || S[k] == null || S[k] === false) delete S[k];
  if (!("page" in patch)) delete S.page;
  writeURL(opts.push);
  render();
}

// ---------- data ----------
let JOBS = [], FILTERS = null, META = null, LIVE = null; // LIVE: result of the last in-browser board check
// Jobs in India / remote worldwide / visa abroad come first (data/jobs.json); tracked roles everywhere else
// (data/jobs-world.json, the bigger file) load right after, so the first page shows without waiting for them.
let WORLD_DONE = false, WORLD_P = Promise.resolve();
async function loadWorld(bust, refresh) {
  if (!META?.world_jobs) { WORLD_DONE = true; return; }
  try {
    const w = await fetch(`data/jobs-world.json${bust}`, { cache: refresh ? "reload" : "no-cache" }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    for (const job of w) prepare(job);
    JOBS = JOBS.concat(w);
  } catch (e) {
    toast(`Couldn't load the ${META.world_jobs.toLocaleString("en-IN")} jobs worldwide (${e.message}). India and remote jobs are shown.`);
  }
  WORLD_DONE = true;
  fillDerived(); fillCountries(); updatedLine(); render();
}
async function load(refresh = false) {
  if (!refresh) $("#list").innerHTML = Array.from({ length: 4 }, () => '<div class="skel"></div>').join("");
  const bust = refresh ? `?t=${Date.now()}` : "";
  try {
    const [j, f, m] = await Promise.all(["data/jobs.json", "data/filters.json", "data/meta.json"].map((u) => fetch(u + bust, { cache: refresh ? "reload" : "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); })));
    JOBS = j; FILTERS = f; META = m; WORLD_DONE = false;
  } catch (e) {
    $("#list").innerHTML = `<div class="empty"><h3>Couldn't load jobs</h3>${esc(e.message)}. Please refresh the page.</div>`;
    $("#count").textContent = "";
    return;
  }
  VOCAB = new Set();
  for (const job of JOBS) prepare(job);
  if (!refresh) fillRoles();
  fillDerived();
  fillCountries();
  updatedLine();
  render();
  WORLD_P = loadWorld(bust, refresh);
  if (refresh) await WORLD_P;
}
function prepare(job) {
  job._title = norm(job.title); job._search = job.search || norm(`${job.title} ${job.company.name}`); job._t = job.posted_at ? Date.parse(job.posted_at) : null;
  job.countries = job.countries || [];
  job.job_url = job.job_url || job.apply_url; // the export leaves job_url out when it equals apply_url
  for (const w of job._search.split(" ")) if (w.length >= 3) VOCAB.add(w);
}
function updatedLine() {
  const gen = new Date(META.generated_at);
  const open = JOBS.filter((j) => j.status !== "closed").length;
  $("#updated").textContent = LIVE
    ? `Live-checked ${ago(LIVE.at)} · ${open.toLocaleString("en-IN")} jobs · ${LIVE.added} new, ${LIVE.closed} closed since snapshot`
    : `Updated ${ago(gen)} · ${META.jobs.toLocaleString("en-IN")} jobs from ${(META.companies || META.company_feeds).toLocaleString("en-IN")} companies${WORLD_DONE ? "" : " · loading jobs worldwide…"}`;
  $("#updated").title = `Snapshot: ${fmtIST(gen)}${LIVE ? ` · live check: ${fmtIST(LIVE.at)}` : ""}`;
}

// ---------- countries (multi-select; empty = all countries, "~" = none) ----------
const PINNED = ["India", "Worldwide (remote)", "Asia-Pacific (remote)"];
const LAST = ["Europe / EMEA (region only)", "Americas (region only)", "Asia-Pacific (region only)", "Remote (country not stated)", "Country not stated"];
let COUNTRIES = [];
function fillCountries() {
  const n = new Map();
  for (const j of JOBS) if (j.status !== "closed") for (const c of j.countries) n.set(c, (n.get(c) || 0) + 1);
  const rest = [...n].filter(([c]) => !PINNED.includes(c) && !LAST.includes(c)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  COUNTRIES = [...PINNED.filter((c) => n.has(c)).map((c) => [c, n.get(c)]), ...rest, ...LAST.filter((c) => n.has(c)).map((c) => [c, n.get(c)])];
  const list = $("#country-list");
  list.innerHTML = COUNTRIES.map(([c, k], i) => `${i === PINNED.filter((p) => n.has(p)).length && i ? '<div class="sep" role="separator"></div>' : ""}<label data-name="${esc(c.toLowerCase())}"><input type="checkbox" value="${esc(c)}"><span>${esc(c)}</span><span class="n">${k.toLocaleString("en-IN")}</span></label>`).join("");
  $("#country-sum").textContent = `${COUNTRIES.length} available`;
}
function countrySel() { // null = all countries
  if (!S.country) return null;
  return new Set(S.country === "~" ? [] : S.country.split("|"));
}
function setCountries(list) {
  const all = COUNTRIES.map(([c]) => c);
  set({ country: list.length === 0 ? "~" : list.length >= all.length && all.every((c) => list.includes(c)) ? "" : list.join("|"), job: "" });
}
// ---------- cities (multi-select; empty = any city) ----------
const citySel = () => (S.city ? S.city.split("|").filter(Boolean) : []);
const setCities = (list) => set({ city: [...new Set(list)].join("|"), job: "" });
function cityLabel() {
  const xs = citySel();
  return !xs.length ? "Any city" : xs.length === 1 ? xs[0] : xs.length === 2 ? xs.join(" + ") : `${xs[0]} + ${xs.length - 1} more`;
}
function countryLabel() {
  const sel = countrySel();
  if (!sel) return "All countries";
  if (!sel.size) return "No country selected";
  const xs = [...sel];
  return xs.length === 1 ? xs[0] : xs.length === 2 ? xs.join(" + ") : `${xs[0]} + ${xs.length - 1} more`;
}

function fillRoles() {
  const roleSel = $("#role");
  for (const cat of FILTERS.role_taxonomy || []) {
    const roles = cat.roles.filter((r) => r.count > 0);
    if (!roles.length) continue;
    const g = document.createElement("optgroup"); g.label = cat.category;
    for (const r of roles) g.append(new Option(`${r.value} (${r.count})`, r.value));
    roleSel.append(g);
  }
}
function fillDerived() {
  const reset = (sel) => { const el = $(sel); while (el.options.length > 1) el.remove(1); return el; };
  const cityCounts = new Map();
  for (const j of JOBS) for (const c of j.locations || []) cityCounts.set(c, (cityCounts.get(c) || 0) + 1);
  const cities = [...cityCounts].filter(([c]) => c !== "India (other)").sort((a, b) => b[1] - a[1]);
  $("#city-list").innerHTML = cities.map(([c, n]) => `<label data-name="${esc(c.toLowerCase())}"><input type="checkbox" value="${esc(c)}"><span>${esc(c)}</span><span class="n">${n.toLocaleString("en-IN")}</span></label>`).join("");
  const comp = new Map();
  for (const j of JOBS) comp.set(j.company.slug, [j.company.name, (comp.get(j.company.slug)?.[1] || 0) + 1]);
  const company = reset("#company");
  for (const [slug, [name, n]] of [...comp].sort((a, b) => a[1][0].localeCompare(b[1][0]))) company.append(new Option(`${name} (${n})`, slug));
  const uniq = (key) => [...new Set(JOBS.map((j) => j[key]).filter(Boolean))].sort();
  const etype = reset("#etype"), sen = reset("#seniority");
  for (const v of uniq("employment_type")) etype.append(new Option(label(v), v));
  for (const v of uniq("seniority")) sen.append(new Option(label(v), v));
  const n = new Map();
  for (const j of JOBS) if (j.status !== "closed") n.set(j.region, (n.get(j.region) || 0) + 1);
  for (const o of $("#where").options) {
    const k = o.value === "from_india" ? (n.get("india") || 0) + (n.get("remote_global") || 0) : o.value ? n.get(o.value) || 0 : JOBS.filter((j) => j.status !== "closed").length;
    o.textContent = `${o.dataset.label} (${k.toLocaleString("en-IN")})`;
  }
}
const WHERE = { from_india: "India + remote (workable from India)", india: "India", remote_global: "Remote · worldwide / APAC",
  abroad_visa: "Abroad · visa sponsorship", global: "Rest of the world" };
const inWhere = (j, w) => (w === "from_india" ? j.region === "india" || j.region === "remote_global" : j.region === w);

// ---------- filtering ----------
const EXP = { fresher: [0, 0], "0-1": [0, 1], "0-2": [0, 2], "0-3": [0, 3], "0-4": [0, 4], "1-3": [1, 3], "2-5": [2, 5], "3-5": [3, 5], "5-8": [5, 8], "8-10": [8, 10], "10+": [10, 60] };
const SAL = { "0-5": [0, 5], "5-10": [5, 10], "10-15": [10, 15], "15-20": [15, 20], "20-25": [20, 25], "25-30": [25, 30], "30-35": [30, 35], "35-50": [35, 50], "50-75": [50, 75], "75-100": [75, 100], "100+": [100, 1e4] };

function defaultSort() {
  const s = S.sort || (person() ? "match" : S.q ? "relevance" : "best");
  return s === "match" && !person() ? (S.q ? "relevance" : "best") : s;
}
// "Best match" (the default): one of the tracked roles, workable from India, fresh, verified, direct apply, details stated.
const REGION_W = { india: 20, remote_global: 18, abroad_visa: 10, global: 0 };
function bestScore(j, now) {
  let s = REGION_W[j.region] ?? 0;
  if ((j.roles || []).length) s += 25;
  s += j._t != null ? Math.max(0, 35 * (1 - (now - j._t) / (45 * 864e5))) : 5; // newer first, fading over 45 days
  if (j.status === "potentially_expired") s -= 20; else if (j.status === "unverified") s -= 5;
  if (j.is_direct_company_apply) s += 5;
  if (j.experience.min != null) s += 3;
  if (j.salary.label) s += 2;
  return s;
}
function filtered() {
  const pq = S.q ? parseQuery(S.q) : null;
  const saved = new Set(store.get("jr.saved")), applied = new Set(store.get("jr.applied"));
  const who = person();
  const cities = citySel().length ? citySel() : pq?.cities.length ? pq.cities : [];
  const csel = countrySel();
  const wm = S.wm ? S.wm.split(",") : [];
  const now = Date.now();
  const out = [];
  let noSalary = 0, noExp = 0;
  for (const j of JOBS) {
    if (S.view === "saved" && !saved.has(j.id)) continue;
    if (S.view === "applied" && !applied.has(j.id)) continue;
    if (who && !pick(j, who)) continue; // not a fresh, likely shortlist for this person
    if (who && S.fit === "high" && j[who].tier !== "high") continue;
    if (who && S.fit === "sap" && !j[who].sap) continue;
    if (pq && pq.terms.length && !pq.terms.every((t) => t.alts.some((a) => hasWord(j._search, a)))) continue;
    if (pq?.remote && j.work_mode !== "remote") continue;
    if (j.status === "closed") continue; // taken down by the company (seen during a live check)
    if (S.where && !inWhere(j, S.where)) continue;
    if (csel && !j.countries.some((c) => csel.has(c))) continue;
    if (S.role && !(j.roles || []).includes(S.role)) continue;
    if (cities.length && !cities.some((c) => (j.locations || []).includes(c))) continue;
    if (S.exp) {
      const [lo, hi] = EXP[S.exp] || [0, 60];
      const e = j.experience;
      if (e.min == null) { if (!S.unspec) continue; }
      else if (S.exp === "fresher" ? !(e.fresher_eligible || e.min === 0) : !(e.min <= hi && (e.max ?? e.min) >= lo)) continue;
    }
    if (S.posted) {
      if (j._t == null) { if (S.hideunk) continue; } else if (now - j._t > Number(S.posted) * 60000) continue;
    } else if (S.hideunk && j._t == null) continue;
    if (S.salary || S.disclosed) {
      const s = j.salary;
      if (s.min_lpa == null) { if (S.disclosed) continue; }
      else if (S.salary) { const [lo, hi] = SAL[S.salary]; if (!(s.min_lpa <= hi && (s.max_lpa ?? s.min_lpa) >= lo)) continue; }
    }
    if (wm.length && !wm.includes(j.work_mode)) continue;
    if (S.company && j.company.slug !== S.company) continue;
    if (S.direct && !j.is_direct_company_apply) continue;
    if (S.verified && j.status !== "active") continue;
    if (S.etype && j.employment_type !== S.etype) continue;
    if (S.sen && j.seniority !== S.sen) continue;
    if (j.salary.min_lpa == null) noSalary++;
    if (j.experience.min == null) noExp++;
    out.push(j);
  }
  const sort = defaultSort();
  // her first choice (SAP) first, then best match, then newest
  if (sort === "match" && who) out.sort((a, b) => (b[who].sap ? 1 : 0) - (a[who].sap ? 1 : 0) || b[who].score - a[who].score || (b._t || 0) - (a._t || 0));
  else if (sort === "relevance" && pq) {
    const phrase = norm(pq.phrase).trim();
    const score = (j) => pq.terms.reduce((s, t) => s + (t.alts.some((a) => hasWord(j._title, a)) ? 10 : 3), 0)
      + (phrase && j._title.includes(` ${phrase} `) ? 15 : 0) + (j._t ? Math.max(0, 3 - (now - j._t) / 864e5 / 10) : 0);
    for (const j of out) j._score = score(j);
    out.sort((a, b) => b._score - a._score || (b._t || 0) - (a._t || 0));
  } else if (sort === "salary") out.sort((a, b) => (b.salary.max_lpa ?? -1) - (a.salary.max_lpa ?? -1) || (b._t || 0) - (a._t || 0));
  else if (sort === "company") out.sort((a, b) => a.company.name.localeCompare(b.company.name));
  else if (sort === "best") { for (const j of out) j._best = bestScore(j, now); out.sort((a, b) => b._best - a._best || (b._t || 0) - (a._t || 0)); }
  else out.sort((a, b) => (b._t || 0) - (a._t || 0));
  return { jobs: out, pq, noSalary, noExp, sort };
}

// ---------- formatting ----------
const label = (s) => String(s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace("Onsite", "On-site").replace("Full Time", "Full-time").replace("Part Time", "Part-time");
function ago(d, now = Date.now()) {
  const s = Math.max(0, (now - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = s / 60, h = m / 60, dd = h / 24;
  if (m < 60) return `${Math.floor(m)} minute${m < 2 ? "" : "s"} ago`;
  if (h < 24) return `${Math.floor(h)} hour${h < 2 ? "" : "s"} ago`;
  if (dd < 30) return `${Math.floor(dd)} day${dd < 2 ? "" : "s"} ago`;
  const mo = dd / 30;
  return mo < 12 ? `${Math.floor(mo)} month${mo < 2 ? "" : "s"} ago` : `${Math.floor(mo / 12)} year${mo < 24 ? "" : "s"} ago`;
}
const fmtIST = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " IST";
function posted(j) {
  if (!j.posted_at) return { text: `Posting date not given — found ${ago(j.first_discovered_at)}`, fresh: false };
  const h = (Date.now() - j._t) / 36e5;
  return { text: `Posted ${ago(j.posted_at)}`, fresh: h < 24 };
}
function avatar(name) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<div class="avatar" aria-hidden="true" style="background:hsl(${hue} 45% 94%);color:hsl(${hue} 45% 32%)">${esc(name.slice(0, 1))}</div>`;
}
const place = (j) => (j.locations || []).filter((l) => l !== "India (other)").join(", ") || j.location_raw || "Location not specified";
const STATUS = { potentially_expired: ["amber", "May be closed"], unverified: ["amber", "Unverified"], closed: ["red", "Closed"] };

// ---------- rendering ----------
function fitBadge(j) {
  const who = person(), f = who && j[who];
  return f ? `${f.sap ? '<span class="badge fit-sap" title="SAP role: her first choice">SAP</span>' : ""}<span class="badge fit-${f.tier}" title="Shortlist fit for ${esc(PEOPLE[who].name)}: ${f.score}/100">${f.tier === "high" ? "High chance" : "Good chance"} · ${f.score}</span>` : "";
}
function personPanel() {
  const who = person(), box = $("#person");
  if (!who) { box.hidden = true; return; }
  const P = PEOPLE[who], open = JOBS.filter((j) => pick(j, who));
  const high = open.filter((j) => j[who].tier === "high").length, sap = open.filter((j) => j[who].sap).length;
  const yrs = META?.candidates?.[who]?.experience_years;
  box.hidden = false;
  box.innerHTML = `<h2>${esc(P.name)} — jobs posted in the last ${FRESH_DAYS} days with a high shortlist chance</h2>
    <p class="facts">${esc(P.facts)}${yrs != null ? ` · about ${esc(yrs)} years' full-time experience` : ""}</p>
    <details class="how"><summary>How these jobs are picked</summary>
      Only jobs the company posted in the last ${FRESH_DAYS} days (a fresh opening is still being screened; jobs with no posting date are left out). SAP jobs come first (her first choice), then best match. Only tech roles in her target families: ${esc(P.targets.join(", "))}. Each job is scored out of 100: role fit 40, share of the job's skills she has used 30, experience asked vs hers 20, location 10 (Delhi NCR, Bengaluru, Hyderabad, Pune or remote in India score highest). 75+ is a high chance, 60–74 a good chance; lower scores are left out.
      <ul>${P.hidden.map((h) => `<li>Left out: ${esc(h)}</li>`).join("")}</ul>
      Jobs found by Refresh get a score with the next snapshot (every morning).</details>
    <div class="pills" role="group" aria-label="Shortlist chance">
      <button type="button" class="pill" data-fit="" aria-pressed="${!S.fit}">All good matches (${open.length.toLocaleString("en-IN")})</button>
      <button type="button" class="pill" data-fit="sap" aria-pressed="${S.fit === "sap"}">SAP jobs (${sap.toLocaleString("en-IN")})</button>
      <button type="button" class="pill" data-fit="high" aria-pressed="${S.fit === "high"}">High chance only (${high.toLocaleString("en-IN")})</button>
    </div>${S.fit === "sap" ? sapSites(P) : `<p class="sap-hint">SAP is her first choice: <button type="button" class="link-btn" data-fit="sap">see SAP jobs and ${P.sapSites.reduce((n, [, l]) => n + l.length, 0)} SAP job sites</button></p>`}`;
}
const onSite = (j) => (j.is_direct_company_apply ? `${j.company.name}'s site` : (j.sources || [])[0] || "the job board");
function whereBadge(j) {
  if (j.region === "remote_global") return '<span class="badge green">Remote · worldwide</span>';
  if (j.region === "abroad_visa") return '<span class="badge blue">Visa sponsorship</span>';
  if (j.region === "global") return `<span class="badge gray" title="Outside India; the posting doesn't offer visa sponsorship">Abroad</span>${j.visa_sponsorship === false ? '<span class="badge gray">No visa sponsorship</span>' : ""}`;
  return "";
}
function card(j, sel) {
  const p = posted(j);
  const saved = store.get("jr.saved").includes(j.id), applied = store.get("jr.applied").includes(j.id);
  const st = STATUS[j.status];
  const apply = esc(j.apply_url || j.job_url);
  return `<article class="job${sel ? " sel" : ""}" data-id="${esc(j.id)}" aria-label="${esc(j.title)} at ${esc(j.company.name)}">
    <div class="job-top">${avatar(j.company.name)}
      <div class="job-main">
        <h3><a href="${apply}" target="_blank" rel="noopener noreferrer nofollow" title="Open the job on ${esc(onSite(j))} to apply" aria-label="${esc(j.title)}: apply on ${esc(onSite(j))} (opens in a new tab)">${esc(j.title)} <span class="ext" aria-hidden="true">↗</span></a></h3>
        <div class="company">${esc(j.company.name)}</div>
        <div class="meta"><span>📍 ${esc(place(j))}</span><span>${esc(j.experience.label)}</span>
          ${j.salary.label ? `<span class="salary">${esc(j.salary.label)}</span>` : '<span class="muted">Salary not disclosed</span>'}
          ${j.work_mode ? `<span class="muted">${esc(label(j.work_mode))}</span>` : ""}</div>
        <div class="sub"><span class="${p.fresh ? "fresh" : ""}" title="${j.posted_at ? esc(fmtIST(j.posted_at)) : ""}">${esc(p.text)}</span><span>· via ${esc(j.sources.join(", "))}</span>
          ${whereBadge(j)}
          ${fitBadge(j)}${j.live ? '<span class="badge new" title="Found by your live check; not yet in the published snapshot">New</span>' : ""}${st ? `<span class="badge ${st[0]}">${st[1]}</span>` : ""}${applied ? '<span class="badge blue">Applied</span>' : ""}</div>
      </div>
      <a class="btn primary apply" href="${apply}" target="_blank" rel="noopener noreferrer nofollow">Apply ↗</a>
    </div>
    <div class="actions">
      <a class="btn primary apply-sm" href="${apply}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Apply for ${esc(j.title)}">Apply ↗</a>
      <a class="btn ghost" href="?job=${esc(j.id)}" data-open="${esc(j.id)}">Details</a>
      <button type="button" class="btn ghost" data-save="${esc(j.id)}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
      <button type="button" class="btn ghost" data-applied="${esc(j.id)}" aria-pressed="${applied}">${applied ? "✓ Applied" : "Mark applied"}</button>
    </div>
  </article>`;
}

function chips(pq) {
  const c = [];
  const add = (key, text) => c.push(`<span class="chip">${esc(text)}<button type="button" data-unset="${key}" aria-label="Remove ${esc(text)}">✕</button></span>`);
  if (S.q) add("q", `“${S.q}”`);
  if (S.country) add("country", S.country === "~" ? "No country selected" : `Countries: ${S.country.split("|").slice(0, 3).join(", ")}${S.country.split("|").length > 3 ? ` +${S.country.split("|").length - 3}` : ""}`);
  if (S.where) add("where", WHERE[S.where] || S.where);
  if (S.role) add("role", S.role);
  if (S.city) add("city", citySel().length === 1 ? S.city : `Cities: ${citySel().slice(0, 3).join(", ")}${citySel().length > 3 ? ` +${citySel().length - 3}` : ""}`);
  if (S.exp) add("exp", $(`#experience option[value="${S.exp}"]`)?.textContent || S.exp);
  if (S.posted) add("posted", $(`#posted option[value="${S.posted}"]`)?.textContent || "");
  if (S.salary) add("salary", $(`#salary option[value="${S.salary}"]`)?.textContent || "");
  if (S.wm) add("wm", S.wm.split(",").map(label).join(", "));
  if (S.unspec) add("unspec", "Incl. experience not stated");
  if (S.disclosed) add("disclosed", "Salary disclosed only");
  if (S.hideunk) add("hideunk", "Has posting date");
  if (S.company) add("company", $(`#company option[value="${CSS.escape(S.company)}"]`)?.textContent.replace(/ \(\d+\)$/, "") || S.company);
  if (S.direct) add("direct", "Direct apply");
  if (S.verified) add("verified", "Verified open");
  if (S.etype) add("etype", label(S.etype));
  if (S.sen) add("sen", label(S.sen));
  if (S.fit === "high" && person()) add("fit", "High chance only");
  if (S.fit === "sap" && person()) add("fit", "SAP jobs only");
  if (pq?.cities.length && !S.city) c.push(`<span class="chip" style="padding-right:12px">City from search: ${esc(pq.cities.join(", "))}</span>`);
  return c.length ? c.join("") + '<button type="button" class="link-btn" data-clear>Clear all</button>' : "";
}

const CITY_SLUG = { Bengaluru: "bengaluru", Hyderabad: "hyderabad", Pune: "pune", Mumbai: "mumbai", Chennai: "chennai", Gurugram: "gurgaon", Noida: "noida", Delhi: "delhi" };
function external(pq) {
  const kw = (S.q || "").trim() || S.role || "";
  if (!kw) return "";
  const city = citySel()[0] || pq?.cities[0] || "";
  const secs = S.posted ? Number(S.posted) * 60 : 0;
  const days = secs ? Math.max(1, Math.ceil(secs / 86400)) : 0;
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const li = new URLSearchParams({ keywords: kw, location: city ? `${city}, India` : "India" }); if (secs) li.set("f_TPR", `r${secs}`);
  const nk = new URLSearchParams({ k: kw }); if (city) nk.set("l", CITY_SLUG[city] || city.toLowerCase()); if (days) nk.set("jobAge", String(Math.min(days, 30)));
  const ind = new URLSearchParams({ q: kw, l: city || "India" }); if (days) ind.set("fromage", String(days <= 1 ? 1 : days <= 3 ? 3 : days <= 7 ? 7 : 14));
  const g = new URLSearchParams({ q: `${kw} jobs ${city ? "in " + city : "in India"}`, ibp: "htl;jobs" });
  const links = [["LinkedIn", `https://www.linkedin.com/jobs/search/?${li}`], ["Naukri", `https://www.naukri.com/${slug(kw)}-jobs${city ? "-in-" + (CITY_SLUG[city] || slug(city)) : ""}?${nk}`],
    ["Indeed", `https://in.indeed.com/jobs?${ind}`], ["Google", `https://www.google.com/search?${g}`]];
  return `Didn't find it? Run the same search on:<div class="links">${links.map(([n, h]) => `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer" aria-label="${n}, opens in a new tab">${n} ↗</a>`).join("")}</div>`;
}

function sapSites(P) { // where SAP openings are posted, shown at the top of her SAP filter
  return `<div class="sap-sites"><h3>Where SAP jobs are posted</h3>
    <p>JobRadar only reads companies' public job feeds, and most SAP employers post elsewhere. These open the SAP searches on their own sites:</p>
    ${P.sapSites.map(([group, links]) => `<div class="group"><strong>${esc(group)}</strong><div class="links">${links.map(([name, url]) =>
      `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)} ↗</a>`).join("")}</div></div>`).join("")}</div>`;
}
function personSearches(who) { // her target roles on the big job sites (most service-company SAP ABAP openings live there)
  const city = citySel()[0] || "", P = PEOPLE[who], sapOnly = S.fit === "sap";
  const row = (kw) => {
    // LinkedIn: entry level + associate, posted in the last 21 days; Naukri: ~1 year's experience, last 15 days (its longest option under 21)
    const li = new URLSearchParams({ keywords: kw, location: city ? `${city}, India` : "India", f_E: "2,3", f_TPR: `r${FRESH_DAYS * 86400}` });
    const nk = new URLSearchParams({ k: kw, experience: "1", jobAge: "15" });
    const slug = kw.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return `<span class="ps"><strong>${esc(kw)}:</strong> <a href="${esc(`https://www.linkedin.com/jobs/search/?${li}`)}" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a> <a href="${esc(`https://www.naukri.com/${slug}-jobs${city ? "-in-" + (CITY_SLUG[city] || city.toLowerCase()) : ""}?${nk}`)}" target="_blank" rel="noopener noreferrer">Naukri ↗</a></span>`;
  };
  const sap = `<span class="ps"><strong>SAP's own openings (SAP Labs India):</strong> <a href="https://jobs.sap.com/go/ABAP-Jobs-in-India/889801/" target="_blank" rel="noopener noreferrer">ABAP jobs in India on SAP Careers ↗</a></span>`
    + P.sapSearches.map(row).join("");
  const rest = sapOnly ? "" : P.searches.filter((k) => !P.sapSearches.includes(k)).map(row).join("");
  return `${sapOnly ? "SAP openings" : `More openings for ${esc(P.name)}'s target roles, SAP first,`} on other job sites (entry level, about 1 year's experience, recent postings):<div class="links">${sap}${rest}</div>`;
}

let lastSelected = null;
function showPage() { // the Customized resumes tab is a page of its own: no search, filters or job list
  const own = S.view === "resumes";
  $(".filterbar").hidden = $(".layout").hidden = own;
  document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-pressed", String((S.view || "all") === t.dataset.view)));
  renderAgent(); // agent.js
  return own;
}
function render() {
  const own = showPage();
  if (!JOBS.length && !META) return;
  // sync controls
  $("#q").value = S.q || "";
  const csel = countrySel();
  $("#country-label").textContent = countryLabel();
  $("#country-btn").classList.toggle("on", !!csel);
  document.querySelectorAll("#country-list input").forEach((c) => { c.checked = !csel || csel.has(c.value); });
  const cs = citySel();
  $("#city-label").textContent = cityLabel();
  $("#city-btn").classList.toggle("on", cs.length > 0);
  document.querySelectorAll("#city-list input").forEach((c) => { c.checked = cs.includes(c.value); });
  for (const [id, key] of [["where", "where"], ["role", "role"], ["experience", "exp"], ["posted", "posted"], ["salary", "salary"], ["company", "company"], ["etype", "etype"], ["seniority", "sen"]]) {
    $("#" + id).value = S[key] || ""; $("#" + id).classList.toggle("on", !!S[key]);
  }
  $("#sort option[value=match]").hidden = !person();
  $("#sort").value = defaultSort();
  const wm = S.wm ? S.wm.split(",") : [];
  document.querySelectorAll('input[name="wm"]').forEach((c) => { c.checked = wm.includes(c.value); });
  $("#inc-unspec-exp").checked = !!S.unspec; $("#disclosed-only").checked = !!S.disclosed; $("#hide-unknown-date").checked = !!S.hideunk;
  $("#direct-only").checked = !!S.direct; $("#verified-only").checked = !!S.verified;
  const more = ["wm", "unspec", "disclosed", "hideunk", "company", "direct", "verified", "etype", "sen"].filter((k) => S[k]).length;
  $("#more-label").textContent = more ? `More filters (${more})` : "More filters";
  $("#more-btn").classList.toggle("on", more > 0);
  $("#saved-count").textContent = store.get("jr.saved").length || "";
  $("#applied-count").textContent = store.get("jr.applied").length || "";
  for (const who of Object.keys(PEOPLE)) $(`#${who}-count`).textContent = JOBS.filter((j) => pick(j, who)).length || "";
  if (own) return;

  const { jobs, pq, noSalary, noExp } = filtered();
  const pages = Math.max(1, Math.ceil(jobs.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(S.page || 1)));
  const slice = jobs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  $("#count").textContent = `${jobs.length.toLocaleString("en-IN")} job${jobs.length === 1 ? "" : "s"}`;
  $("#show-btn").textContent = `Show ${jobs.length.toLocaleString("en-IN")} jobs`;
  $("#chips").innerHTML = chips(pq);
  personPanel();
  const notes = [];
  if (pq?.corrected) notes.push(`Showing results for “${pq.corrected}”.`);
  if ((S.salary) && noSalary && !S.disclosed) notes.push(`${noSalary} don't disclose salary (shown anyway).`);
  if (S.exp && S.unspec && noExp) notes.push(`${noExp} don't state experience.`);
  $("#notes").textContent = notes.join(" ");
  const selected = S.job && jobs.some((j) => j.id === S.job) ? S.job : slice[0]?.id;
  $("#list").innerHTML = slice.length ? slice.map((j) => card(j, wide() && j.id === selected)).join("")
    : `<div class="empty"><h3>${S.view === "saved" ? "No saved jobs yet" : S.view === "applied" ? "No jobs marked as applied yet" : "No jobs match these filters right now"}</h3>
       ${person() && S.fit === "sap" ? `No SAP opening in JobRadar's company feeds fits ${esc(PEOPLE[person()].name)} right now: the SAP jobs posted there in the last ${FRESH_DAYS} days ask 4+ years or are lead / functional roles. Most junior SAP ABAP openings are posted on the SAP job sites listed above.`
         : person() ? `None of ${esc(PEOPLE[person()].name)}'s likely shortlists match these filters. Try “All good matches”, another city or a longer posting window.` : S.view ? "Use ☆ Save or Mark applied on any job." : S.country === "~" ? "Pick at least one country in the Countries menu." : 'Try a longer posting window, another city, or tick "Also show jobs that don\'t state experience" in More filters.'}
       ${!S.view || person() ? '<div style="margin-top:12px"><button type="button" class="btn" data-clear>Clear filters</button></div>' : ""}</div>`;
  $("#pager").innerHTML = pages > 1 ? `<button type="button" class="btn" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${page} of ${pages}</span><button type="button" class="btn" data-page="${page + 1}" ${page >= pages ? "disabled" : ""}>Next</button>` : "";
  $("#external").innerHTML = person() ? personSearches(person()) : S.view ? "" : external(pq);
  if (wide()) { if (selected && selected !== lastSelected) showDetail(selected, false); if (!selected) { $("#detail").hidden = true; lastSelected = null; } } // reopen it when jobs come back
  else if (S.job) showDetail(S.job, true); else closeDetail();
}

const wide = () => matchMedia("(min-width: 1180px)").matches;
const detailCache = new Map();
async function showDetail(id, overlay) {
  lastSelected = id;
  const box = $("#detail");
  box.hidden = false;
  box.classList.toggle("open", overlay);
  const j = JOBS.find((x) => x.id === id);
  if (!j) { box.innerHTML = '<p>This job is no longer in the latest snapshot.</p>'; return; }
  box.innerHTML = `<button type="button" class="btn back" data-back>← Back to jobs</button><div class="skel"></div>`;
  let d = detailCache.get(id);
  if (!d) {
    // (a prefetch may be in flight; a second request is cheap and served from the HTTP cache)
    try { d = await fetch(`data/jobs/${encodeURIComponent(id)}.json`).then((r) => (r.ok ? r.json() : null)); } catch { d = null; }
    if (d) detailCache.set(id, d);
  }
  if (lastSelected !== id) return;
  const p = posted(j);
  const saved = store.get("jr.saved").includes(id), applied = store.get("jr.applied").includes(id);
  const st = STATUS[j.status] || ["green", "Verified active"];
  const skillList = (xs) => (xs || []).map((s) => `<span class="badge blue">${esc(s)}</span>`).join(" ");
  box.innerHTML = `<button type="button" class="btn back" data-back>← Back to jobs</button>
    <div style="display:flex;gap:12px;align-items:flex-start">${avatar(j.company.name)}<div><h2><a class="title-link" href="${esc(j.apply_url || j.job_url)}" target="_blank" rel="noopener noreferrer nofollow" title="Open the job on ${esc(onSite(j))} to apply">${esc(j.title)} <span class="ext" aria-hidden="true">↗</span></a></h2><div class="company">${esc(j.company.name)}${d?.department ? " · " + esc(d.department) : ""}</div></div></div>
    <div class="meta" style="margin-top:12px"><span>📍 ${esc(place(j))}</span><span>${esc(j.experience.label)}</span>${j.salary.label ? `<span class="salary">${esc(j.salary.label)}</span>` : '<span class="muted">Salary not disclosed</span>'}${j.employment_type ? `<span class="muted">${esc(label(j.employment_type))}</span>` : ""}</div>
    <div class="detail-actions">
      <a class="btn primary" href="${esc(j.apply_url || j.job_url)}" target="_blank" rel="noopener noreferrer nofollow">Apply on ${j.is_direct_company_apply ? "company site" : esc(onSite(j))} ↗</a>
      <button type="button" class="btn" data-save="${esc(id)}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
      <button type="button" class="btn" data-applied="${esc(id)}" aria-pressed="${applied}">${applied ? "✓ Applied" : "Mark applied"}</button>
      <button type="button" class="btn" data-share="${esc(id)}">Share</button>
    </div>
    <div class="dl">
      <div><span>Published</span>${j.posted_at ? esc(fmtIST(j.posted_at)) : "Not given by the company"}<br><small class="muted">${esc(p.text)}</small></div>
      <div><span>First found by JobRadar</span>${esc(fmtIST(j.first_discovered_at))}</div>
      <div><span>Status</span><span class="badge ${st[0]}">${st[1]}</span></div>
      <div><span>Last verified</span>${j.last_verified_at ? esc(fmtIST(j.last_verified_at)) : "—"}</div>
      <div><span>Experience</span>${esc(j.experience.label)}${d?.experience?.text ? `<br><small class="muted"><em>“${esc(d.experience.text)}”</em></small>` : ""}</div>
      <div><span>Salary</span>${j.salary.label ? esc(j.salary.label) : "Not disclosed by employer"}</div>
    </div>
    ${fitBox(j)}
    ${d?.required_skills?.length ? `<h4>Required skills</h4><div class="skills">${skillList(d.required_skills)}</div>` : ""}
    ${d?.preferred_skills?.length ? `<h4>Nice to have</h4><div class="skills">${skillList(d.preferred_skills)}</div>` : ""}
    <h4>About the role</h4>
    <div class="desc">${d?.description_html || (d?.description_text ? esc(d.description_text).replace(/\n/g, "<br>") : "<p class='muted'>The company's feed didn't include a description. Open the job on the company site for details.</p>")}</div>
    ${d?.source_links?.length ? `<h4>Sources</h4><p class="muted" style="font-size:13px">${d.source_links.map((s) => `<a href="${esc(s.url || s.apply_url)}" target="_blank" rel="noopener noreferrer">${esc(s.provider)}</a>`).join(" · ")}</p>` : ""}`;
  if (overlay) box.scrollTop = 0;
}
function fitBox(j) {
  const out = [];
  for (const [who, P] of Object.entries(PEOPLE)) {
    const f = j[who];
    if (!f) continue;
    out.push(`<div class="fitbox" data-fitbox="${who}"><h4>${f.tier === "high" ? "High" : "Good"} shortlist chance for ${esc(P.name)} · ${f.score}/100</h4>
      <ul>${f.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
      ${f.gaps.length ? `<p class="gaps">Not on her resume yet: ${esc(f.gaps.join(", "))}</p>` : ""}</div>`);
  }
  return out.join("");
}
function closeDetail() { const box = $("#detail"); box.classList.remove("open"); if (!wide()) box.hidden = true; }

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, Math.max(2400, msg.length * 55));
}
function toggleMark(key, id, on, off) {
  const list = store.get(key); const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else list.push(id);
  store.set(key, list); toast(i >= 0 ? off : on);
  const keepJob = S.job; render(); if (keepJob && (wide() || S.job)) showDetail(keepJob, !wide());
  else if (wide() && lastSelected) showDetail(lastSelected, false);
}

// ---------- sheet ----------
let lastFocus = null;
function openSheet() { lastFocus = document.activeElement; const w = $("#sheet"); w.hidden = false; w.classList.remove("closing"); $(".sheet .icon-btn").focus(); }
function closeSheet() {
  const w = $("#sheet"); if (w.hidden) return;
  w.classList.add("closing");
  setTimeout(() => { w.hidden = true; w.classList.remove("closing"); lastFocus?.focus(); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220);
}

// ---------- events ----------
$("#search-form").addEventListener("submit", (e) => { e.preventDefault(); set({ q: $("#q").value.trim(), job: "" }); });
for (const [id, key] of [["where", "where"], ["role", "role"], ["experience", "exp"], ["posted", "posted"], ["salary", "salary"], ["company", "company"], ["etype", "etype"], ["seniority", "sen"]])
  $("#" + id).addEventListener("change", (e) => set({ [key]: e.target.value, job: "" }));
$("#sort").addEventListener("change", (e) => set({ sort: e.target.value }));
document.querySelectorAll('input[name="wm"]').forEach((c) => c.addEventListener("change", () => set({ wm: [...document.querySelectorAll('input[name="wm"]:checked')].map((x) => x.value).join(",") })));
for (const [id, key] of [["inc-unspec-exp", "unspec"], ["disclosed-only", "disclosed"], ["hide-unknown-date", "hideunk"], ["direct-only", "direct"], ["verified-only", "verified"]])
  $("#" + id).addEventListener("change", (e) => set({ [key]: e.target.checked ? "1" : "" }));
$("#more-btn").addEventListener("click", openSheet);
$("#clear-all").addEventListener("click", () => { S = { view: S.view }; writeURL(); render(); });
$("#sheet").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const openPop = document.querySelector(".ms-pop:not([hidden])");
  if (openPop) { closePop(openPop.id.replace("-pop", ""), true); return; }
  if (!$("#sheet").hidden) closeSheet(); else if ($("#detail").classList.contains("open")) set({ job: "" });
});
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  const view = t.dataset.view === "all" ? "" : t.dataset.view;
  set({ view, job: "", ...(PEOPLE[view] ? {} : { fit: "", sort: S.sort === "match" ? "" : S.sort }) });
}));
document.body.addEventListener("click", (e) => {
  const el = e.target.closest("[data-open],[data-save],[data-applied],[data-unset],[data-clear],[data-page],[data-back],[data-share],[data-fit]");
  if (!el) {
    const art = e.target.closest(".job");
    if (art && wide() && !e.target.closest("a,button")) { set({ job: art.dataset.id }); }
    return;
  }
  if ("fit" in el.dataset) set({ fit: el.dataset.fit, job: "" });
  else if (el.dataset.open) { e.preventDefault(); set({ job: el.dataset.open }, { push: !wide() }); }
  else if (el.dataset.save) toggleMark("jr.saved", el.dataset.save, "Saved in this browser", "Removed from saved");
  else if (el.dataset.applied) toggleMark("jr.applied", el.dataset.applied, "Marked as applied", "Unmarked");
  else if (el.dataset.unset) set({ [el.dataset.unset]: "", job: "" });
  else if ("clear" in el.dataset) { S = { view: S.view }; writeURL(); render(); }
  else if (el.dataset.page) { set({ page: el.dataset.page }); scrollTo({ top: 0 }); }
  else if ("back" in el.dataset) { history.length > 1 && !wide() ? history.back() : set({ job: "" }); }
  else if (el.dataset.share) {
    const url = `${location.origin}${location.pathname}?job=${el.dataset.share}`;
    (navigator.share ? navigator.share({ url }) : navigator.clipboard.writeText(url).then(() => toast("Link copied"))).catch(() => {});
  }
});
addEventListener("popstate", () => { readURL(); render(); });
matchMedia("(min-width: 1180px)").addEventListener("change", () => { lastSelected = null; render(); });

// ---------- multi-select popovers (countries, cities) ----------
function openPop(k) {
  for (const other of ["country", "city"]) if (other !== k) closePop(other, false);
  $(`#${k}-pop`).hidden = false; $(`#${k}-btn`).setAttribute("aria-expanded", "true");
  $(`#${k}-find`).value = ""; filterPopList(k, "");
  (matchMedia("(pointer: fine)").matches ? $(`#${k}-find`) : $(`#${k}-list input`))?.focus();
}
function closePop(k, focusBtn) {
  if ($(`#${k}-pop`).hidden) return;
  $(`#${k}-pop`).hidden = true; $(`#${k}-btn`).setAttribute("aria-expanded", "false");
  if (focusBtn) $(`#${k}-btn`).focus();
}
function filterPopList(k, q) {
  q = q.trim().toLowerCase();
  document.querySelectorAll(`#${k}-list label`).forEach((l) => { l.hidden = !!q && !l.dataset.name.includes(q); });
  document.querySelectorAll(`#${k}-list .sep`).forEach((x) => { x.hidden = !!q; });
}
for (const k of ["country", "city"]) {
  $(`#${k}-btn`).addEventListener("click", () => ($(`#${k}-pop`).hidden ? openPop(k) : closePop(k, false)));
  $(`#${k}-find`).addEventListener("input", (e) => filterPopList(k, e.target.value));
  $(`#${k}-done`).addEventListener("click", () => closePop(k, true));
}
document.addEventListener("pointerdown", (e) => { for (const k of ["country", "city"]) if (!e.target.closest(`#${k}-ms`)) closePop(k, false); });
$("#city-list").addEventListener("change", () => setCities([...document.querySelectorAll("#city-list input:checked")].map((c) => c.value)));
$("#city-none").addEventListener("click", () => setCities([]));
$("#city-popular").addEventListener("click", () => setCities(["Bengaluru", "Hyderabad", "Pune"]));
$("#city-ncr").addEventListener("click", () => setCities(["Delhi NCR", "Gurugram", "Noida"]));
$("#city-remote").addEventListener("click", () => setCities(["Remote India", "Global Remote", "Remote APAC"]));
$("#country-list").addEventListener("change", () => setCountries([...document.querySelectorAll("#country-list input:checked")].map((c) => c.value)));
$("#country-all").addEventListener("click", () => setCountries(COUNTRIES.map(([c]) => c)));
$("#country-none").addEventListener("click", () => setCountries([]));
$("#country-india").addEventListener("click", () => setCountries(["India"]));
$("#country-abroad").addEventListener("click", () => setCountries(COUNTRIES.map(([c]) => c).filter((c) => c !== "India")));

// ---------- Refresh: check every company's official job board live, from this browser ----------
// The boards' public APIs (Greenhouse, Lever, Ashby, SmartRecruiters) allow cross-site reads, so no server or token is
// involved. New postings are classified with the backend's own rules (data/rules.json); postings the company removed
// are hidden. Experience/salary/skills parsing for new jobs comes with the next snapshot.
let RULES = null;
const rx = (p) => new RegExp(p, "i");
async function loadRules() {
  if (RULES) return RULES;
  const r = await fetch(`data/rules.json?t=${Date.now()}`, { cache: "reload" }).then((x) => x.json());
  RULES = { ...r, cityRe: r.city_aliases.map(([p, c]) => [rx(p), c]), indiaRe: rx(r.india), indiaCodeRe: new RegExp(r.india_code), remoteRe: rx(r.remote), globalRe: rx(r.global), apacRe: rx(r.apac),
    locSplit: rx(r.location_split), visaNo: rx(r.visa_no), visaYes: rx(r.visa_yes), countryRe: r.country_rules.map(([p, c]) => [rx(p), c]),
    codeRe: new RegExp(r.country_code_re, "g"), stateRe: new RegExp(r.us_state_re), provRe: rx(r.ca_province_re), cSplit: new RegExp(r.country_split),
    placeRe: r.place_rules.map(([p, c]) => [rx(p), c]), regionRe: r.region_rules.map(([p, c]) => [rx(p), c]), provCodeRe: new RegExp(r.ca_province_code_re), cRemoteRe: rx(r.country_remote_re),
    roleRe: (r.roles || []).map(([role, pats]) => [role, pats.map(rx)]) };
  return RULES;
}
function classifyLocations(parts, countryHint, remoteFlag) { // mirrors services/locations.normalize_locations
  const R = RULES, labels = [];
  let india = ["IN", "IND", "INDIA"].includes(String(countryHint || "").toUpperCase()), remote = !!remoteFlag, glob = false, apac = false;
  for (const raw of parts) for (const seg of String(raw || "").split(R.locSplit)) {
    if (!seg.trim()) continue;
    const hit = R.cityRe.find(([re]) => re.test(seg));
    if (hit) { india = true; labels.push(hit[1]); if (hit[1] === "Gurugram" || hit[1] === "Noida") labels.push("Delhi NCR"); }
    if (R.indiaRe.test(seg) || R.indiaCodeRe.test(seg)) india = true; // code IN is case-sensitive (see backend)
    if (R.remoteRe.test(seg)) { remote = true; if (R.globalRe.test(seg)) glob = true; if (R.apacRe.test(seg)) apac = true; }
  }
  if (remote && india) labels.push("Remote India"); else if (remote && glob) labels.push("Global Remote"); else if (remote && apac) labels.push("Remote APAC");
  if (india && !labels.some((l) => !["Remote APAC", "Remote India", "Global Remote", "India (other)"].includes(l)) && !labels.includes("Remote India")) labels.push("India (other)");
  return [...new Set(labels)];
}
const fold = (t) => [...t].map((ch) => RULES.letters[ch] ?? ch).join("").normalize("NFD").replace(/\p{M}/gu, ""); // "Zürich" -> "Zurich"
function countriesFor(raw, locs) { // mirrors services/countries.countries_for
  const R = RULES, text = fold(String(raw || "")), hits = (rules, t) => rules.filter(([re]) => re.test(t)).map(([, c]) => c);
  let out = [];
  if (locs.some((l) => l !== "Global Remote" && l !== "Remote APAC")) out.push("India");
  for (const seg of text.split(R.cSplit)) {
    if (!seg.trim() || /\bindia\b/i.test(seg)) continue;
    if (R.provRe.test(seg) || R.provCodeRe.test(seg)) { out.push("Canada"); continue; }
    const named = [...hits(R.countryRe, seg), ...[...seg.matchAll(R.codeRe)].map((m) => R.country_codes[m[1]])];
    if (R.stateRe.test(seg)) named.push("United States");
    out.push(...(named.length ? named : hits(R.placeRe, seg)));
  }
  if (locs.includes("Global Remote")) out.push("Worldwide (remote)");
  if (locs.includes("Remote APAC")) out.push("Asia-Pacific (remote)");
  if (!out.length) out = hits(R.regionRe, text);
  if (!out.length) out = [R.cRemoteRe.test(text) ? "Remote (country not stated)" : "Country not stated"];
  return [...new Set(out)];
}
function visaFrom(text) { const t = String(text || "").toLowerCase().replace(/\s+/g, " "); return !t ? null : RULES.visaNo.test(t) ? false : RULES.visaYes.test(t) ? true : null; }
const textOf = (html) => { const d = document.createElement("div"); d.innerHTML = String(html || "").replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, ""); return d.textContent || ""; };

async function getJSON(url, signal) { const r = await fetch(url, { signal, cache: "no-store" }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
async function leverBoard(api, b, signal) {
  const posts = [];
  for (let skip = 0; skip <= 5000; skip += 100) {
    const d = await getJSON(`${api}/v0/postings/${encodeURIComponent(b)}?mode=json&skip=${skip}&limit=100`, signal);
    for (const p of d) posts.push({ id: p.id, title: p.text, parts: [p.categories?.location || "", ...(p.categories?.allLocations || [])], countryHint: p.country, remote: p.workplaceType === "remote",
      posted: p.createdAt ? new Date(p.createdAt).toISOString() : null, url: p.hostedUrl, apply: p.applyUrl || p.hostedUrl,
      text: [p.descriptionPlain, ...(p.lists || []).map((l) => `${l.text}\n${textOf(l.content)}`), p.additionalPlain].filter(Boolean).join("\n") });
    if (d.length < 100) return { posts, complete: true };
  }
  return { posts, complete: false };
}
const BOARD = { // each returns {posts:[{id,title,parts,countryHint,remote,posted,url,apply,text}], complete}
  async greenhouse(b, signal) {
    const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b)}/jobs`, signal);
    return { complete: true, posts: (d.jobs || []).map((j) => ({ id: String(j.id), title: j.title, parts: [j.location?.name || ""], posted: j.first_published, url: j.absolute_url, apply: j.absolute_url, text: "" })) };
  },
  lever: (b, signal) => leverBoard("https://api.lever.co", b, signal),
  lever_eu: (b, signal) => leverBoard("https://api.eu.lever.co", b, signal), // Lever's EU data region
  async ashby(b, signal) {
    const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(b)}`, signal);
    const addr = (a) => { const p = a?.postalAddress || {}; return [p.addressLocality, p.addressRegion, p.addressCountry].filter(Boolean).join(", "); };
    return { complete: true, posts: (d.jobs || []).filter((j) => j.isListed !== false).map((j) => ({ id: j.id, title: j.title,
      parts: [j.location || "", addr(j.address), ...(j.secondaryLocations || []).flatMap((s) => [s.location || "", addr(s.address)])], remote: !!j.isRemote,
      posted: j.publishedAt, url: j.jobUrl, apply: j.applyUrl || j.jobUrl, text: j.descriptionPlain || "" })) };
  },
  async workable(b, signal) {
    const d = await getJSON(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(b)}?details=true`, signal);
    return { complete: true, posts: (d.jobs || []).map((j) => {
      const locs = j.locations?.length ? j.locations : [{ city: j.city, region: j.state, country: j.country }];
      const remote = String(j.telecommuting).toLowerCase() === "true";
      const codes = new Set(locs.map((l) => String(l.countryCode || "").toUpperCase()));
      return { id: j.shortcode, title: j.title, parts: [...locs.map((l) => [l.city, l.region, l.country].filter(Boolean).join(", ")), ...(remote ? ["Remote"] : [])],
        countryHint: codes.size === 1 && codes.has("IN") ? "IN" : null, remote, posted: j.published_on, url: j.url, apply: j.application_url || j.url, text: textOf(j.description) };
    }) };
  },
  async smartrecruiters(b, signal) {
    const posts = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const d = await getJSON(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(b)}/postings?limit=100&offset=${offset}&country=in`, signal);
      for (const p of d.content || []) posts.push({ id: String(p.id), title: p.name, parts: [p.location?.fullLocation || "", p.location?.city || ""], countryHint: p.location?.country, remote: !!p.location?.remote,
        posted: p.releasedDate, url: `https://jobs.smartrecruiters.com/${b}/${p.id}`, apply: `https://jobs.smartrecruiters.com/${b}/${p.id}`, text: "" });
      if (offset + 100 >= (d.totalFound || 0) || !(d.content || []).length) return { posts, complete: true };
    }
    return { posts, complete: false };
  },
};
const PROVIDER = { greenhouse: "Greenhouse", lever: "Lever", lever_eu: "Lever", ashby: "Ashby", smartrecruiters: "SmartRecruiters", workable: "Workable" };

const rolesOf = (title) => { const t = String(title || "").replace(/_/g, " "); return RULES.roleRe.filter(([, rs]) => rs.some((re) => re.test(t))).map(([r]) => r); };
function liveJob(feed, p) { // a card for a posting that isn't in the snapshot yet, or null when it's out of scope (mirrors ingest.decide_region)
  const locs = classifyLocations(p.parts, p.countryHint, p.remote);
  const visa = visaFrom(p.text);
  const roles = rolesOf(p.title);
  const india = locs.some((l) => l !== "Global Remote" && l !== "Remote APAC");
  const region = india ? "india" : locs.includes("Global Remote") || locs.includes("Remote APAC") ? "remote_global" : visa === true ? "abroad_visa" : roles.length ? "global" : null;
  if (!region || !p.title) return null;
  const raw = [...new Set(p.parts.filter(Boolean))].join(" | ");
  const now = new Date().toISOString();
  const id = `live-${feed.provider}-${p.id}`.replace(/[^A-Za-z0-9_-]/g, "_");
  detailCache.set(id, { description_text: p.text || null, live: true });
  return { id, title: p.title.trim(), company: feed.company, locations: locs, location_raw: raw || null,
    experience: { min: null, max: null, fresher_eligible: null, label: "Experience: see posting" }, salary: { label: null, min_lpa: null, max_lpa: null },
    employment_type: null, work_mode: p.remote ? "remote" : null, seniority: null, category: null, roles, skills: [],
    posted_at: p.posted ? new Date(p.posted).toISOString() : null, first_discovered_at: now, last_verified_at: now, status: "active",
    sources: [PROVIDER[feed.provider]], apply_url: p.apply || p.url, job_url: p.url, is_direct_company_apply: true, visa_sponsorship: visa, region,
    countries: countriesFor(raw, locs), src: [`${feed.provider}:${p.id}`], live: true, search: norm(`${p.title} ${feed.company.name}`) };
}

async function liveCheck(onProgress) {
  await Promise.all([loadRules(), WORLD_P]);
  const feeds = await fetch(`data/feeds.json?t=${Date.now()}`, { cache: "reload" }).then((r) => (r.ok ? r.json() : []));
  const known = new Map(); // "provider:id" -> job
  const byCompany = new Map(); // company slug -> its jobs (closure check per board without scanning every job)
  for (const j of JOBS) {
    for (const k of j.src || []) known.set(k, j);
    if (!byCompany.has(j.company.slug)) byCompany.set(j.company.slug, []);
    byCompany.get(j.company.slug).push(j);
  }
  let done = 0, failed = 0, added = 0, closed = 0;
  const queue = [...feeds];
  async function worker() {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
      try {
        const { posts, complete } = await BOARD[f.provider](f.board, ctl.signal);
        const seen = new Set();
        for (const p of posts) {
          const key = `${f.provider}:${p.id}`;
          seen.add(key);
          if (known.has(key)) { const j = known.get(key); if (j.status === "closed") { j.status = "active"; closed--; } j.last_verified_at = new Date().toISOString(); continue; }
          const j = liveJob(f, p);
          if (j) { prepare(j); JOBS.push(j); known.set(key, j); added++; }
        }
        if (complete) { // the company removed these postings since the snapshot
          for (const j of byCompany.get(f.company.slug) || []) {
            const mine = (j.src || []).filter((k) => k.startsWith(`${f.provider}:`));
            if (mine.length && !mine.some((k) => seen.has(k)) && j.status !== "closed") { j.status = "closed"; closed++; }
          }
        }
      } catch { failed++; } finally { clearTimeout(timer); onProgress(++done, feeds.length); }
    }
  }
  await Promise.all(Array.from({ length: 24 }, worker)); // 24 boards at a time
  return { added, closed, failed, total: feeds.length, at: new Date() };
}

let refreshing = false;
$("#refresh-btn").addEventListener("click", async () => {
  if (refreshing) return;
  refreshing = true;
  const btn = $("#refresh-btn"), lbl = $("#refresh-label"), before = META?.generated_at;
  btn.classList.add("spin"); btn.setAttribute("aria-busy", "true");
  lbl.textContent = "Loading snapshot…";
  try {
    detailCache.clear();
    LIVE = null;
    await load(true); // 1) newest published snapshot
    const newer = META && META.generated_at !== before;
    // 2) every company's board, live
    const r = await liveCheck((d, n) => { lbl.textContent = `Checking ${d}/${n}`; });
    LIVE = r;
    fillDerived(); fillCountries(); updatedLine(); render();
    toast(`${newer ? "Loaded a newer snapshot. " : ""}Checked ${r.total - r.failed} of ${r.total} company boards just now: ${r.added} new job${r.added === 1 ? "" : "s"}, ${r.closed} closed${r.failed ? ` (${r.failed} couldn't be reached)` : ""}.`);
  } catch (e) {
    toast(`Refresh failed: ${e.message || e}`);
  } finally {
    refreshing = false; btn.classList.remove("spin"); btn.removeAttribute("aria-busy"); lbl.textContent = "Refresh";
  }
});

// Speed: start downloading a job's details as soon as the pointer or keyboard focus reaches its card.
function prefetch(id) {
  if (!id || detailCache.has(id) || id.startsWith("live-")) return;
  detailCache.set(id, null);
  fetch(`data/jobs/${encodeURIComponent(id)}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) detailCache.set(id, d); else detailCache.delete(id); }).catch(() => detailCache.delete(id));
}
$("#list").addEventListener("pointerover", (e) => prefetch(e.target.closest(".job")?.dataset.id));
$("#list").addEventListener("focusin", (e) => prefetch(e.target.closest(".job")?.dataset.id));

readURL();
load();

/* "Customized resumes" tab. The job agent runs on the owner's Mac (repo ai-job-application-agent,
   agent/serve.py) and this page talks to it on 127.0.0.1. This site is public, so nothing from the agent is ever
   published: a visitor without the agent sees only the intro. No request is made until the owner clicks Connect,
   because Chrome asks the visitor for permission the first time. */
"use strict";

const AGENT = "http://127.0.0.1:8799";
const agent = { on: store.get("jr.agent")[0] === 1, data: null, error: "", busy: false, timer: 0, html: "" };

async function agentFetch(path, opts = {}) {
  return fetch(AGENT + path, { cache: "no-store", targetAddressSpace: "loopback", ...opts });
}
async function agentLoad() {
  clearTimeout(agent.timer);
  try {
    const r = await agentFetch("/state");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const had = agent.data?.running, before = agent.data?.jobs.length;
    agent.data = await r.json(); agent.error = "";
    if (!agent.on) { agent.on = true; store.set("jr.agent", [1]); }
    if (had && !agent.data.running) { const n = agent.data.jobs.length - (agent.startCount ?? before); toast(n > 0 ? `${n} new customized resume${n === 1 ? "" : "s"}` : "Search finished: no new matching jobs"); }
    if (agent.data.running && agent.startCount == null) agent.startCount = agent.data.jobs.length;
    if (!agent.data.running) agent.startCount = null;
  } catch { agent.error = "offline"; }
  agent.busy = false;
  renderAgent();
  if (S.view === "resumes" && agent.data?.running) agent.timer = setTimeout(agentLoad, 5000);
}
async function agentRun() {
  agent.busy = true; renderAgent();
  try {
    const r = await agentFetch("/run", { method: "POST" });
    if (!r.ok && r.status !== 409) throw new Error(`HTTP ${r.status}`);
    toast(r.status === 409 ? "A search is already running" : "Started. New jobs appear here as they are ready.");
  } catch { toast("Couldn't reach the agent on this Mac"); }
  agentLoad();
}
async function agentFile(id, kind, name) {
  const tab = kind === "tex" ? null : open("", "_blank"); // opened on the click itself, or the popup blocker stops it
  try {
    const r = await agentFetch(`/file?job=${encodeURIComponent(id)}&kind=${kind}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const url = URL.createObjectURL(await r.blob());
    if (tab) tab.location = url;
    else { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch { tab?.close(); toast("Couldn't open the file"); }
}

const agLink = (u) => (/^https?:\/\//i.test(u || "") ? u : ""); // links come from job boards: never a javascript: URL
const agList = (title, text) => (text ? `<h4>${title}</h4><ul>${text.split("; ").map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
function agentJob(j) {
  const after = j.Compat_After, applied = store.get("jr.applied").includes(j.Job_ID), id = esc(j.Job_ID);
  const ready = j.Status === "To apply", tone = ready ? "green" : after >= 65 ? "blue" : "gray"; // the agent decides what is ready
  return `<details class="ag" data-ag="${id}"><summary>
      <span class="ag-title"><strong>${esc(j.Title)}</strong><span class="muted">${esc(j.Company)}${j.Location ? ` · ${esc(j.Location)}` : ""}</span></span>
      ${applied ? '<span class="badge green">Applied</span>' : ""}
      <span class="badge ${tone}">${after ? `${esc(j.Compat_Before)}% → ${esc(after)}% · ${esc(ready ? "Ready" : j.Status)}` : "Not scored"}</span></summary>
    <div class="ag-body">
      <div class="ag-actions">
        ${agLink(j.Job_Link) ? `<a class="btn primary small" href="${esc(agLink(j.Job_Link))}" target="_blank" rel="noopener noreferrer">Open job to apply</a>` : ""}
        ${j.files.includes("pdf") ? `<button type="button" class="btn small" data-agfile="pdf" data-id="${id}">Resume PDF</button>` : ""}
        ${j.files.includes("tex") ? `<button type="button" class="btn small" data-agfile="tex" data-id="${id}" data-name="${esc(`Resume_${j.Company}_${j.Title}`.replace(/[^A-Za-z0-9]+/g, "_"))}.tex">LaTeX</button>` : ""}
        ${j.files.includes("report") ? `<button type="button" class="btn small" data-agfile="report" data-id="${id}">Full report</button>` : ""}
        <button type="button" class="btn ghost" data-applied="${id}" aria-pressed="${applied}">${applied ? "✓ Applied" : "Mark applied"}</button>
      </div>
      ${after ? `<dl class="ag-scores">
        <div><dt>Original resume</dt><dd>${esc(j.Compat_Before)}%</dd></div><div><dt>Customized</dt><dd>${esc(after)}%</dd></div>
        <div><dt>Keywords matched</dt><dd>${esc(j.Keyword_Alignment)}%</dd></div><div><dt>Shortlist chance</dt><dd>${esc(j.Shortlisting)}</dd></div></dl>` : ""}
      ${j.Notes ? `<p class="ag-note">${esc(j.Notes)}</p>` : ""}
      ${agList("Why she may be shortlisted", j.Strengths)}${agList("Risks", j.Risks)}
      ${j.Keywords_Not_Claimed ? `<h4>Asked for, but not on her resume</h4><p>${esc(j.Keywords_Not_Claimed)}</p>` : ""}
      ${j.Recruiter_Email ? `<h4>Email to the recruiter <button type="button" class="link-btn" data-agcopy="${id}">Copy</button></h4><pre class="ag-mail">${esc(j.Recruiter_Email)}</pre>` : ""}
      <p class="muted ag-when">Posted ${esc(j.Posted_At)} · added ${esc(j.Added_At)}. Scores are AI estimates, not the company's.</p>
    </div></details>`;
}
function renderAgent() {
  const box = $("#agent");
  box.hidden = S.view !== "resumes";
  if (box.hidden) { clearTimeout(agent.timer); return; }
  if (agent.on && !agent.data && !agent.error && !agent.busy) { agent.busy = true; agentLoad(); }
  const d = agent.data, live = d && !agent.error;
  const last = d?.last_run, problem = { ai_unavailable: "ChatGPT was unavailable or at its limit, so the rest wait for the next search", setup_incomplete: "the agent's setup is incomplete", crashed: "it stopped with an error" }[last?.problem];
  const status = agent.error ? "Can't reach the agent. It works only in Chrome on the Mac it runs on, while the Mac is on. If Chrome asked to access apps on this device, choose Allow."
    : !agent.on && !d ? "Finds new matching jobs, customizes her resume for each and lists them here. Works only on the owner's Mac; resumes are never uploaded to this site."
    : !d ? "Connecting…"
    : d.running ? "Searching and customizing now. This takes a few minutes; new jobs appear below as they are ready."
    : last ? `Last search ${last.finished}${problem ? `: ${problem}` : `: ${last.stats.added_to_sheet || 0} added, ${last.stats.ai_reject || 0} rejected`}. Also runs every morning.` : "Ready. Also runs every morning.";
  const html = `<div class="ag-head"><div><h2>Customized resumes</h2><p id="agent-status" role="status">${esc(status)}</p></div>
      ${live ? `<button type="button" class="btn primary" data-agrun ${d.running || agent.busy ? "disabled" : ""}>${d.running ? "Searching…" : "Find jobs and customize"}</button>`
        : `<button type="button" class="btn" data-agconnect ${agent.busy ? "disabled" : ""}>${agent.error ? "Try again" : "Connect"}</button>`}</div>
    ${live ? `<div class="ag-list">${d.jobs.map(agentJob).join("") || '<p class="muted">No customized resumes yet.</p>'}</div>
      ${d.rejected.length ? `<details class="ag-rej" data-ag="rejected"><summary>Rejected after reading the description (${d.rejected.length})</summary><ul>${d.rejected.map((r) => `<li>${agLink(r.Job_Link) ? `<a href="${esc(agLink(r.Job_Link))}" target="_blank" rel="noopener noreferrer">${esc(r.Title)}</a>` : esc(r.Title)}, ${esc(r.Company)}: ${esc(r.Notes)}</li>`).join("")}</ul></details>` : ""}` : ""}`;
  if (html === agent.html) return; // keeps focus and scroll while polling
  const opened = new Set([...box.querySelectorAll("details[open]")].map((x) => x.dataset.ag));
  box.innerHTML = agent.html = html;
  box.querySelectorAll("details").forEach((x) => { x.open = opened.has(x.dataset.ag); });
}
$("#agent").addEventListener("click", (e) => {
  const b = e.target.closest("[data-agrun],[data-agconnect],[data-agfile],[data-agcopy]");
  if (!b) return;
  if ("agrun" in b.dataset) agentRun();
  else if ("agconnect" in b.dataset) { agent.busy = true; agent.error = ""; renderAgent(); agentLoad(); }
  else if (b.dataset.agfile) agentFile(b.dataset.id, b.dataset.agfile, b.dataset.name);
  else navigator.clipboard.writeText(agent.data.jobs.find((j) => j.Job_ID === b.dataset.agcopy).Recruiter_Email).then(() => toast("Email copied"), () => toast("Couldn't copy"));
});
showPage(); // opened straight on this tab: don't wait for the job data

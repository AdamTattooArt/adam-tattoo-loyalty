const $ = s => document.querySelector(s);
async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
const TIER_LABEL = { FULL_DAY: "Full Day", T150: "£150+", T100: "£100+" };

$("#admin-login").onsubmit = async e => {
  e.preventDefault();
  try { await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password: new FormData(e.target).get("password") }) }); showAdmin(); }
  catch (err) { $("#login-error").textContent = err.message; }
};
$("#admin-logout").onclick = async () => { await api("/api/admin/logout", { method: "POST" }); location.reload(); };

async function showAdmin() {
  const code = new URLSearchParams(location.search).get("code");
  if (code) $("#search").value = code;
  $("#login-box").classList.add("hidden");
  $("#admin-view").classList.remove("hidden");
  await loadStats(); await loadClients(); await loadSettings(); await loadPortfolio();
}
async function loadStats() {
  const s = await api("/api/admin/stats");
  $("#stats").innerHTML = `
    <div class="stat"><div class="n">${s.total_clients}</div><div class="l">Clients</div></div>
    <div class="stat"><div class="n">${s.total_sessions}</div><div class="l">Sessions</div></div>
    <div class="stat"><div class="n">${s.active_vouchers}</div><div class="l">Vouchers ready</div></div>
    <div class="stat"><div class="n">${s.vouchers_redeemed}</div><div class="l">Vouchers used</div></div>`;
}
async function loadSettings() {
  const s = await api("/api/admin/settings");
  $("#tier-settings").innerHTML = Object.entries(s.tiers).map(([k, t]) => `
    <div class="row" style="align-items:end">
      <label style="flex:1.2">${t.label}</label>
      <label>Stamps needed<input id="target-${k}" type="number" min="1" max="20" value="${t.target}"></label>
      <label>Discount %<input id="discount-${k}" type="number" min="1" max="90" value="${t.discount}"></label>
    </div>`).join("");
}
$("#save-settings").onclick = async () => {
  const tiers = {};
  for (const k of Object.keys(TIER_LABEL)) tiers[k] = { target: $("#target-" + k).value, discount: $("#discount-" + k).value };
  try { await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ tiers }) }); $("#settings-msg").textContent = "Saved."; loadStats(); loadClients(); }
  catch (e) { $("#settings-msg").textContent = e.message; }
};
$("#delete-demo").onclick = async () => {
  if (!confirm("Delete the DEMO client and all its data?")) return;
  await api("/api/admin/demo", { method: "DELETE" }); loadStats(); loadClients();
};
let searchTimer;
$("#search").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadClients, 250); };

async function loadClients() {
  const list = await api("/api/admin/clients?search=" + encodeURIComponent($("#search").value));
  $("#clients").innerHTML = list.length ? list.map(clientHtml).join("") : `<p class="hint">No clients found.</p>`;
  list.forEach(bindClient);
}
function clientHtml(c) {
  const tiers = Object.entries(c.progress).map(([k, p]) =>
    `<div>${TIER_LABEL[k]}: <strong>${Math.min(p.stamps, p.target)}/${p.target}</strong>${p.voucher_active ? ` · <span style="color:var(--green)">${p.discount}% voucher ready</span> <button class="btn small green" data-redeem="${c.id}:${k}">Redeem voucher</button>` : ""}</div>`).join("");
  const sessions = c.sessions.slice(0, 5).map(s =>
    `<li><span>${s.date} · £${Number(s.price).toFixed(0)}${s.full_day ? " · Full day" : ""}</span><span class="stamp-tag">${s.tier ? TIER_LABEL[s.tier] + " stamp" : "no stamp"}</span></li>`).join("");
  return `<div class="client-row" id="client-${c.id}">
    <h3>${esc(c.name)} ${c.is_demo ? '<span style="color:var(--red);font-size:12px">DEMO</span>' : ""}</h3>
    <div class="meta" style="color:var(--muted);font-size:13px">${esc(c.phone)} · ${esc(c.member_code)}</div>
    <div style="margin:10px 0;font-size:14px">${tiers}</div>
    <form class="add-session" data-id="${c.id}">
      <div class="row">
        <label>Price £<input name="price" type="number" min="0" step="1" required placeholder="150"></label>
        <label>Date<input name="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
      </div>
      <label class="check"><input name="full_day" type="checkbox"> Full-day session</label>
      <label>Note (optional)<input name="note" type="text" placeholder="e.g. forearm piece"></label>
      <button class="btn small" type="submit">Add session + stamp</button>
      <span class="msg" style="font-size:13px;color:var(--gold2)"></span>
    </form>
    ${sessions ? `<ul class="history" style="margin-top:10px">${sessions}</ul>` : ""}
  </div>`;
}
function bindClient(c) {
  const row = document.getElementById("client-" + c.id);
  row.querySelector(".add-session").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await api(`/api/admin/clients/${c.id}/sessions`, { method: "POST", body: JSON.stringify({ price: f.get("price"), date: f.get("date"), full_day: !!f.get("full_day"), note: f.get("note") }) });
      row.querySelector(".msg").textContent = r.voucherUnlocked ? "🎉 Voucher unlocked!" : (r.tier ? "Stamp added." : "Saved (under £100, no stamp).");
      setTimeout(() => { loadClients(); loadStats(); }, 900);
    } catch (err) { row.querySelector(".msg").textContent = err.message; }
  };
  row.querySelectorAll("[data-redeem]").forEach(btn => btn.onclick = async () => {
    const [id, tier] = btn.dataset.redeem.split(":");
    if (!confirm(`Redeem this ${TIER_LABEL[tier]} voucher? Stamps for this tier reset to 0.`)) return;
    await api(`/api/admin/clients/${id}/redeem`, { method: "POST", body: JSON.stringify({ tier }) });
    loadClients(); loadStats();
  });
}
// ---------- Portfolio ----------
async function loadPortfolio() {
  const data = await api("/api/portfolio");
  renderPortfolio(data.works || []);
}
function renderPortfolio(works) {
  const box = $("#portfolio-list");
  if (!works.length) { box.innerHTML = `<p class="hint">No works yet — add your first photo above.</p>`; return; }
  box.innerHTML = works.map((w, i) => `
    <div class="portfolio-row">
      <img src="${w.image_url}" alt="${esc(w.title)}">
      <div class="portfolio-meta">
        <strong>${esc(w.title)}</strong>
        <div class="meta" style="color:var(--muted);font-size:13px">${esc(w.style || "—")}</div>
        ${w.description ? `<div style="font-size:13px;margin-top:3px">${esc(w.description)}</div>` : ""}
        <div style="margin-top:6px">
          <button class="btn small ghost" data-move="${w.id}:up" ${i === 0 ? "disabled" : ""}>↑ Up</button>
          <button class="btn small ghost" data-move="${w.id}:down" ${i === works.length - 1 ? "disabled" : ""}>↓ Down</button>
          <button class="btn small red" data-del="${w.id}">Delete</button>
        </div>
      </div>
    </div>`).join("");
  box.querySelectorAll("[data-move]").forEach(btn => btn.onclick = async () => {
    const [id, direction] = btn.dataset.move.split(":");
    const r = await api(`/api/admin/portfolio/${id}/move`, { method: "POST", body: JSON.stringify({ direction }) });
    renderPortfolio(r.works);
  });
  box.querySelectorAll("[data-del]").forEach(btn => btn.onclick = async () => {
    if (!confirm("Delete this work from My Work? The photo will be removed.")) return;
    const r = await api(`/api/admin/portfolio/${btn.dataset.del}`, { method: "DELETE" });
    renderPortfolio(r.works);
  });
}
$("#portfolio-form").onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const file = f.get("photo");
  const msg = $("#portfolio-msg");
  if (!file || !file.size) { msg.textContent = "Choose a photo first."; return; }
  if (!file.type.startsWith("image/")) { msg.textContent = "That file is not an image."; return; }
  if (file.size > 8 * 1024 * 1024) { msg.textContent = "Photo is over 8 MB — please use a smaller one."; return; }
  msg.textContent = "Uploading…";
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  try {
    const r = await api("/api/admin/portfolio", {
      method: "POST",
      body: JSON.stringify({ title: f.get("title"), style: f.get("style"), description: f.get("description"), image: dataUrl })
    });
    msg.textContent = "Added to My Work.";
    e.target.reset();
    renderPortfolio(r.works);
  } catch (err) { msg.textContent = err.message; }
};

// try existing session
api("/api/admin/stats").then(showAdmin).catch(() => {});

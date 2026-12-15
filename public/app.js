const $ = s => document.querySelector(s);

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

// tabs
$("#tab-login").onclick = () => { $("#login-form").classList.remove("hidden"); $("#register-form").classList.add("hidden"); $("#tab-login").classList.add("active"); $("#tab-register").classList.remove("active"); };
$("#tab-register").onclick = () => { $("#register-form").classList.remove("hidden"); $("#login-form").classList.add("hidden"); $("#tab-register").classList.add("active"); $("#tab-login").classList.remove("active"); };

$("#login-form").onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api("/api/login", { method: "POST", body: JSON.stringify({ phone: f.get("phone"), pin: f.get("pin") }) }); loadCard(); }
  catch (err) { $("#auth-error").textContent = err.message; }
};
$("#register-form").onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await api("/api/register", { method: "POST", body: JSON.stringify({ name: f.get("name"), phone: f.get("phone"), pin: f.get("pin") }) }); loadCard(); }
  catch (err) { $("#auth-error").textContent = err.message; }
};
$("#logout").onclick = async () => { await api("/api/logout", { method: "POST" }); location.reload(); };

const TIER_TEXT = {
  FULL_DAY: { title: "Full-day sessions" },
  T150: { title: "Tattoos £150+" },
  T100: { title: "Tattoos £100+" }
};

async function loadCard() {
  let me;
  try { me = await api("/api/me"); }
  catch { $("#auth").classList.remove("hidden"); $("#card-view").classList.add("hidden"); return; }
  $("#auth").classList.add("hidden");
  $("#card-view").classList.remove("hidden");
  $("#c-name").textContent = me.name;
  $("#c-since").textContent = "Member since " + new Date(me.member_since.replace(" ", "T") + "Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  $("#c-code").textContent = me.member_code;

  const banners = [];
  const tiersHtml = Object.entries(me.progress).map(([key, p]) => {
    if (p.voucher_active) banners.push(`<div class="voucher">🎉 <strong>${p.discount}% OFF unlocked!</strong><br>Your ${TIER_TEXT[key].title} voucher is ready — mention it when booking your next tattoo.</div>`);
    const dots = Array.from({ length: p.target }, (_, i) => `<div class="dot ${i < p.stamps ? "filled" : ""}">✦</div>`).join("");
    return `<div class="tier"><div class="tier-top"><span>${TIER_TEXT[key].title}<br><small style="color:var(--muted)">${p.target} stamps unlock ${p.discount}% off</small></span><span class="count">${Math.min(p.stamps, p.target)}/${p.target}</span></div><div class="dots">${dots}</div></div>`;
  }).join("");
  $("#voucher-banner").innerHTML = banners.join("");
  $("#tiers").innerHTML = tiersHtml;

  const hist = $("#history");
  if (!me.sessions.length) { $("#no-history").classList.remove("hidden"); hist.innerHTML = ""; }
  else {
    $("#no-history").classList.add("hidden");
    hist.innerHTML = me.sessions.map(s => {
      const tag = s.tier ? `<span class="stamp-tag">✦ ${TIER_TEXT[s.tier].title} stamp</span>` : `<span class="stamp-tag" style="color:var(--muted)">no stamp (under £100)</span>`;
      return `<li><div>${new Date(s.date).toLocaleDateString("en-GB")}${s.full_day ? " · Full day" : ""}<div class="meta">${s.note ? escapeHtml(s.note) : ""}</div></div><div style="text-align:right">£${Number(s.price).toFixed(0)}<br>${tag}</div></li>`;
    }).join("");
  }
  const qr = await api("/api/me/qr");
  $("#c-qr").src = qr.qr;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---------- My Work (portfolio gallery) ----------
let allWorks = [];
let activeStyle = "All";

async function loadPortfolio() {
  try {
    const data = await api("/api/portfolio");
    allWorks = data.works || [];
  } catch { allWorks = []; }
  renderFilters();
  renderWorks();
}
function renderFilters() {
  const styles = [...new Set(allWorks.map(w => w.style).filter(Boolean))];
  const box = $("#work-filters");
  if (styles.length < 2) { box.classList.add("hidden"); box.innerHTML = ""; activeStyle = "All"; return; }
  box.classList.remove("hidden");
  box.innerHTML = ["All", ...styles].map(s =>
    `<button class="chip ${s === activeStyle ? "active" : ""}" data-style="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join("");
  box.querySelectorAll(".chip").forEach(ch => ch.onclick = () => { activeStyle = ch.dataset.style; renderFilters(); renderWorks(); });
}
function renderWorks() {
  const grid = $("#work-grid");
  const works = activeStyle === "All" ? allWorks : allWorks.filter(w => w.style === activeStyle);
  $("#work-empty").classList.toggle("hidden", works.length > 0);
  grid.innerHTML = works.map(w => `
    <figure class="work-item" data-id="${w.id}" tabindex="0">
      <img src="${w.image_url}" alt="${escapeHtml(w.title)}" loading="lazy">
      <figcaption><span class="work-title">${escapeHtml(w.title)}</span>${w.style ? `<span class="work-style">${escapeHtml(w.style)}</span>` : ""}</figcaption>
    </figure>`).join("");
  grid.querySelectorAll(".work-item").forEach(el => {
    const open = () => openLightbox(allWorks.find(w => w.id == el.dataset.id));
    el.onclick = open;
    el.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
}
function openLightbox(w) {
  if (!w) return;
  $("#lb-img").src = w.image_url;
  $("#lb-img").alt = w.title;
  $("#lb-title").textContent = w.title;
  $("#lb-style").textContent = w.style || "";
  $("#lb-desc").textContent = w.description || "";
  $("#lightbox").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}
function closeLightbox() {
  $("#lightbox").classList.add("hidden");
  document.body.style.overflow = "";
}
$("#lb-close").onclick = closeLightbox;
$("#lightbox").onclick = e => { if (e.target.id === "lightbox") closeLightbox(); };
document.addEventListener("keydown", e => { if (e.key === "Escape") closeLightbox(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
loadCard();
loadPortfolio();

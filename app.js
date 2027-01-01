(() => {
const L = window.Logic, C = window.CONFIG;
// Periksa dulu semua yang dibutuhkan, supaya tidak pernah layar kosong
if (!window.supabase) return bootError("supabase-lib.js tidak terbaca. Unggah ulang file itu.");
if (!L) return bootError("logic.js tidak terbaca. Unggah ulang file itu.");
if (!C) return bootError("config.js tidak terbaca. Cek tanda kutip dan koma di file itu.");
const url = String(C.SUPABASE_URL || "").trim().replace(/\/(rest\/v1)?\/*$/, "");
const key = String(C.SUPABASE_KEY || "").trim();
if (url.includes("GANTI") || key.includes("GANTI")) return bootError("config.js belum diisi.\nIsi SUPABASE_URL dan SUPABASE_KEY (lihat README langkah 2).");
if (!/^https?:\/\/\S+$/.test(url)) return bootError("SUPABASE_URL di config.js harus diawali https://");
if (!key) return bootError("SUPABASE_KEY di config.js masih kosong.");
if (key.startsWith("sb_secret_")) return bootError("Itu SECRET key. Ganti dengan publishable key, lalu buat ulang secret key tersebut di Supabase.");
const $ = s => document.querySelector(s);
const view = $("#view"), modal = $("#modal");
const TOKEN = "kontrakan-sesi";
const store = {
  get: () => { try { return localStorage.getItem(TOKEN); } catch { return null; } },
  set: v => { try { v ? localStorage.setItem(TOKEN, v) : localStorage.removeItem(TOKEN); } catch {} }
};
let db;
const connect = token => db = window.supabase.createClient(url, key,
  { auth: { persistSession: false }, global: { headers: token ? { "x-session": token } : {} } });
connect(store.get());
async function rpc(name, args) {
  const { data: out, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return out;
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rp = n => (n < 0 ? "-" : "") + "Rp " + Math.abs(Number(n)).toLocaleString("id-ID");
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const tgl = s => new Date(s + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const bln = k => new Date(k.slice(0, 7) + "-01T00:00:00").toLocaleDateString("id-ID", { month: "short", year: "numeric" });
const num = s => Number(String(s).replace(/\D/g, ""));

let data = null;
const filter = { mode: "bulan", value: today() };

// ---------- data ----------
async function fetchAll(table) {             // Supabase membatasi 1000 baris per permintaan
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data: part, error } = await db.from(table).select("*").order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...part);
    if (part.length < 1000) return rows;
  }
}
async function load() {
  const users = await rpc("list_accounts");
  if (!users.length) { store.set(null); connect(); throw new Error("Silakan masuk."); }
  const names = ["settings", "units", "tenancies", "sales", "transactions"];
  const res = await Promise.all(names.map(fetchAll));
  data = Object.fromEntries(names.map((n, i) => [n, res[i]]));
  data.accounts = users;
  data.transactions.sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
}
async function save(table, row, id) {
  const q = id ? db.from(table).update(row).eq("id", id) : db.from(table).insert(row);
  const { data: out, error } = await q.select();
  if (error) throw error;
  if (!out.length) throw new Error("Data tidak tersimpan (tidak punya akses).");
}
async function remove(table, id) {
  const { error } = await db.from(table).delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// ---------- alat tampilan ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3500);
}
const field = (label, name, value = "", attrs = "") => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const money = (label, name, value, required = true) =>
  field(label, name, value || value === 0 ? Number(value).toLocaleString("id-ID") : "", `inputmode="numeric" data-money ${required ? "required" : ""}`);
const select = (label, name, options, value) => `<label>${label}<select name="${name}">${options.map(([v, t]) =>
  `<option value="${v}" ${String(v) === String(value) ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
const accounts = [["kas", "Kas (tunai)"], ["bank", "Bank"]];

function openModal(title, body) {
  modal.innerHTML = `<div class="head"><h2>${esc(title)}</h2><button class="small" data-close>Tutup</button></div>${body}`;
  if (!modal.open) modal.showModal();
}
// form dalam modal; onSave boleh melempar error untuk ditampilkan
function formModal(title, fields, onSave, onDelete, warning = "Yakin hapus?") {
  openModal(title, `<form>${fields}<p class="error" role="alert"></p><button class="primary">Simpan</button>
    ${onDelete ? '<button type="button" class="danger" data-delete>Hapus</button>' : ""}</form>`);
  const form = modal.querySelector("form");
  const run = async fn => {
    const buttons = form.querySelectorAll("button"); buttons.forEach(b => b.disabled = true);
    try { await fn(); await load(); modal.close(); render(); toast("Tersimpan"); }
    catch (e) { form.querySelector(".error").textContent = e.message; }
    finally { buttons.forEach(b => b.disabled = false); }
  };
  form.onsubmit = e => { e.preventDefault(); run(() => onSave(Object.fromEntries(new FormData(form)))); };
  if (onDelete) form.querySelector("[data-delete]").onclick = () => { if (confirm(warning)) run(onDelete); };
}
document.addEventListener("input", e => {
  if (e.target.matches("[data-money]")) { const n = e.target.value.replace(/\D/g, ""); e.target.value = n ? Number(n).toLocaleString("id-ID") : ""; }
});
const need = (v, msg) => { if (!v) throw new Error(msg); return v; };

// ---------- filter periode ----------
const periodKey = () => filter.value.slice(0, { hari: 10, bulan: 7, tahun: 4 }[filter.mode]);
const inPeriod = () => data.transactions.filter(x => x.date.startsWith(periodKey()));
const periodLabel = () => filter.mode === "hari" ? tgl(filter.value) : filter.mode === "bulan" ? bln(filter.value) : filter.value.slice(0, 4);
function filterBar() {
  const input = filter.mode === "hari" ? `<input type="date" id="fval" value="${filter.value}">`
    : filter.mode === "bulan" ? `<input type="month" id="fval" value="${filter.value.slice(0, 7)}">`
    : `<input type="number" id="fval" min="2000" max="2100" value="${filter.value.slice(0, 4)}">`;
  return `<div class="filter"><select id="fmode" aria-label="Jenis periode">${[["hari", "Per hari"], ["bulan", "Per bulan"], ["tahun", "Per tahun"]]
    .map(([v, t]) => `<option value="${v}" ${v === filter.mode ? "selected" : ""}>${t}</option>`).join("")}</select>${input}</div>`;
}
const stat = (label, value, cls = "") => `<div class="card stat"><span>${label}</span><b class="${cls}">${rp(value)}</b></div>`;
function periodStats(list) {
  const i = L.total(list, "masuk"), o = L.total(list, "keluar");
  return stat("Pemasukan", i, "in") + stat("Pengeluaran", o, "out") + stat("Selisih", i - o, i - o < 0 ? "out" : "");
}
function personCard(list) {
  const rows = L.byPerson(list);
  return `<section class="card"><h2>Pengeluaran per orang · ${periodLabel()}</h2>${rows.map(r =>
    `<div class="row"><div>${esc(r.name)}<small>${r.count} transaksi</small></div><b class="end">${rp(r.total)}</b></div>`).join("")
    || '<p class="muted">Belum ada pengeluaran yang diberi nama.</p>'}</section>`;
}

// ---------- data turunan ----------
const rent = t => L.rentStatus(t, data.transactions.filter(x => x.tenancy_id === t.id), today());
// peringatan sebelum menghapus: sebutkan pembayaran yang ikut hilang
function warnDelete(name, filter) {
  const list = data.transactions.filter(filter);
  return `Hapus ${name}?` + (list.length ? `\n\n${list.length} pembayaran (${rp(L.total(list, "masuk"))}) ikut terhapus dari Arus Kas, dan saldo berkurang.` : "")
    + "\n\nTidak bisa dibatalkan.";
}
const unitWarning = id => {
  const ids = data.tenancies.filter(t => t.unit_id === id).map(t => t.id);
  return warnDelete(`kontrakan ${unitName(id)} beserta data penyewanya`, x => ids.includes(x.tenancy_id));
};
const tenantWarning = id => warnDelete(`penyewa ${data.tenancies.find(t => t.id === id).tenant_name}`, x => x.tenancy_id === id);
const saleWarning = id => warnDelete(`data ${data.sales.find(s => s.id === id).buyer_name}`, x => x.sale_id === id);
async function destroy(table, id, warning) {
  if (!confirm(warning)) return;
  try { await remove(table, id); await load(); modal.close(); render(); toast("Terhapus"); }
  catch (e) { toast(e.message); }
}
const debtText = s => s.debtMonths.map(d => `${bln(d.m)} ${rp(d.a)}`).join(", ");
const unitName = id => data.units.find(u => u.id === id)?.name ?? "?";
const salePaid = s => Number(s.paid_before) + L.total(data.transactions.filter(x => x.sale_id === s.id), "masuk");
const txTitle = x => {
  if (x.tenancy_id) { const t = data.tenancies.find(t => t.id === x.tenancy_id); return `Sewa ${unitName(t?.unit_id)} · ${t?.tenant_name}`; }
  if (x.sale_id) { const s = data.sales.find(s => s.id === x.sale_id); return `Cicilan rumah ${s?.house} · ${s?.buyer_name}`; }
  if (x.type === "pindah") return x.account === "kas" ? "Pindah Kas → Bank" : "Pindah Bank → Kas";
  return x.category || (x.type === "masuk" ? "Pemasukan" : "Pengeluaran");
};

// ---------- halaman ----------
function chart(list) {
  if (filter.mode === "hari") return "";
  const year = filter.mode === "tahun";
  const [y, m] = filter.value.split("-").map(Number);
  const n = year ? 12 : new Date(y, m, 0).getDate();
  const bars = Array.from({ length: n }, (_, i) => {
    const part = list.filter(x => Number(x.date.slice(year ? 5 : 8, year ? 7 : 10)) === i + 1);
    return [L.total(part, "masuk"), L.total(part, "keluar")];
  });
  const max = Math.max(1, ...bars.flat());
  return `<section class="card"><h2>Grafik ${periodLabel()} <small class="muted">(<span class="in">masuk</span> / <span class="out">keluar</span>)</small></h2>
    <div class="chart">${bars.map(([a, b], i) => `<div title="${year ? "Bulan" : "Tgl"} ${i + 1}: masuk ${rp(a)}, keluar ${rp(b)}">
    <i style="height:${a / max * 100}%"></i><i style="height:${b / max * 100}%"></i></div>`).join("")}</div>
    <div class="axis"><span>1</span><span>${year ? "bulan" : "tanggal"}</span><span>${n}</span></div></section>`;
}

const pages = {
  dashboard() {
    const list = inPeriod(), bal = L.balances(data.settings[0], data.transactions);
    const rents = data.tenancies.map(t => ({ t, s: rent(t) }));
    const unpaid = rents.filter(r => r.s.current && r.s.current.left > 0);
    const owing = rents.filter(r => r.s.debt > 0).sort((a, b) => b.s.debt - a.s.debt);
    const houses = data.sales.map(s => ({ s, left: s.total - salePaid(s) })).filter(h => h.left > 0);
    const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
    const row = (go, title, sub, value, cls) => `<div class="row clickable" data-go="${go}"><div>${esc(title)}<small>${esc(sub)}</small></div><b class="end ${cls}">${rp(value)}</b></div>`;
    return `<div class="head"><h1>Dashboard</h1>${filterBar()}</div>
      <div class="stats">${periodStats(list)}${stat("Saldo kas", bal.kas)}${stat("Saldo bank", bal.bank)}${stat("Total saldo", bal.kas + bal.bank)}</div>
      ${chart(list)}
      <div class="cols">
        <section class="card"><h2>Belum bayar bulan ${bln(today())} (${unpaid.length})</h2>${unpaid.map(({ t, s }) =>
          row("tenancy:" + t.id, `${unitName(t.unit_id)} · ${t.tenant_name}`,
            `Jatuh tempo ${tgl(s.current.due)}${s.current.overdue ? " · terlambat" : ""}${s.current.paid ? " · baru dicicil" : ""}`,
            s.current.left, s.current.overdue ? "out" : "warn")).join("") || '<p class="muted">Semua sudah bayar.</p>'}</section>
        <section class="card"><h2>Hutang sewa · ${rp(sum(owing, r => r.s.debt))}</h2>${owing.map(({ t, s }) =>
          row("tenancy:" + t.id, `${unitName(t.unit_id)} · ${t.tenant_name}`, debtText(s) + (t.end_month ? " · sudah keluar" : ""), s.debt, "out")).join("") || '<p class="muted">Tidak ada hutang.</p>'}</section>
        <section class="card"><h2>Hutang rumah · ${rp(sum(houses, h => h.left))}</h2>${houses.map(({ s, left }) =>
          row("sale:" + s.id, `${s.house} · ${s.buyer_name}`, s.certificate_held ? "Sertifikat di saya" : "Sertifikat tidak di saya", left, "warn")).join("")
          || '<p class="muted">Tidak ada hutang rumah.</p>'}</section>
        ${personCard(list)}
      </div>`;
  },
  kas() {
    const list = inPeriod();
    const cats = new Map();
    list.filter(x => x.type === "keluar").forEach(x => { const k = L.cleanName(x.category) || "Lain-lain"; cats.set(k, (cats.get(k) || 0) + Number(x.amount)); });
    return `<div class="head"><h1>Arus Kas</h1>${filterBar()}</div>
      <div class="actions"><button class="primary" data-act="tx:keluar">+ Pengeluaran</button><button data-act="tx:masuk">+ Pemasukan</button><button data-act="tx:pindah">Pindah Kas/Bank</button></div>
      <div class="stats">${periodStats(list)}</div>
      <div class="cols">${personCard(list)}
        <section class="card"><h2>Pengeluaran per kategori</h2>${[...cats].sort((a, b) => b[1] - a[1]).map(([k, v]) =>
          `<div class="row"><div>${esc(k)}</div><b class="end">${rp(v)}</b></div>`).join("") || '<p class="muted">Belum ada.</p>'}</section></div>
      <section class="card"><h2>Transaksi ${periodLabel()}</h2>${list.map(x => `<div class="row clickable" data-act="edit:${x.id}">
        <div>${esc(txTitle(x))}<small>${esc([tgl(x.date), x.account === "kas" ? "Kas" : "Bank", x.person && "untuk " + x.person, x.note].filter(Boolean).join(" · "))}</small></div>
        <b class="end ${x.type === "masuk" ? "in" : x.type === "keluar" ? "out" : ""}">${x.type === "masuk" ? "+" : x.type === "keluar" ? "−" : ""}${rp(x.amount)}</b></div>`).join("")
        || '<p class="muted">Belum ada transaksi di periode ini.</p>'}</section>`;
  },
  kontrakan() {
    const units = [...data.units].sort((a, b) => a.name.localeCompare(b.name, "id", { numeric: true }));
    const active = id => data.tenancies.find(t => t.unit_id === id && !t.end_month);
    const former = data.tenancies.filter(t => t.end_month);
    return `<div class="head"><h1>Kontrakan</h1><button class="primary" data-act="unit:">+ Kontrakan</button></div>
      <p class="muted">${units.filter(u => !active(u.id)).length} kosong dari ${units.length} kontrakan</p>
      <div class="grid">${units.map(u => {
        const t = active(u.id), s = t && rent(t);
        const badge = !t ? '<span class="badge muted">Kosong</span>' : s.debt ? '<span class="badge out">Ada hutang</span>'
          : s.current?.left ? '<span class="badge warn">Belum bayar</span>' : s.current ? '<span class="badge in">Lunas</span>' : '<span class="badge muted">Belum mulai</span>';
        return `<section class="card"><div class="head"><h2>${esc(u.name)}</h2>${badge}</div>
          ${t ? `<p>${esc(t.tenant_name)}<br><span class="muted">${rp(L.priceAt(t.rates, L.mIndex(today())))}/bulan · bayar tiap tanggal ${t.due_day}</span>
                 ${s.debt ? `<br><span class="out">Hutang ${rp(s.debt)}</span><br><span class="muted">${debtText(s)}</span>` : ""}</p>` : `<p class="muted">${esc(u.note || "Siap disewakan")}</p>`}
          <div class="actions">${t ? `<button class="small primary" data-act="pay:${t.id}">Bayar</button><button class="small" data-act="debt:${t.id}">Isi hutang</button><button class="small" data-go="tenancy:${t.id}">Rincian</button>`
            : `<button class="small primary" data-act="tenant:${u.id}">+ Penyewa</button>`}<button class="small" data-act="unit:${u.id}">Edit</button><button class="small danger" data-act="delunit:${u.id}">Hapus</button></div></section>`;
      }).join("") || '<p class="muted">Belum ada kontrakan. Tambahkan yang pertama.</p>'}</div>
      ${former.length ? `<section class="card"><h2>Penyewa yang sudah keluar</h2>${former.map(t => { const s = rent(t); return `<div class="row clickable" data-go="tenancy:${t.id}">
        <div>${esc(unitName(t.unit_id))} · ${esc(t.tenant_name)}<small>${bln(t.start_month)} – ${bln(t.end_month)}</small></div>
        <b class="end ${s.debt ? "out" : "muted"}">${s.debt ? rp(s.debt) : "Lunas"}</b></div>`; }).join("")}</section>` : ""}`;
  },
  hutang() {
    const list = data.sales.map(s => ({ s, paid: salePaid(s) })).sort((a, b) => (b.s.total - b.paid) - (a.s.total - a.paid));
    return `<div class="head"><h1>Hutang Rumah</h1><button class="primary" data-act="sale:">+ Pembeli</button></div>
      <div class="grid">${list.map(({ s, paid }) => `<section class="card">
        <div class="head"><h2>${esc(s.house)}</h2><span class="badge ${s.total > paid ? "warn" : "in"}">${s.total > paid ? "Belum lunas" : "Lunas"}</span></div>
        <p>${esc(s.buyer_name)}<br><span class="muted">Harga ${rp(s.total)} · dibayar ${rp(paid)}</span><br>Sisa <b>${rp(Math.max(s.total - paid, 0))}</b></p>
        <p><span class="badge ${s.certificate_held ? "in" : "muted"}">Sertifikat ${s.certificate_held ? "di saya" : "tidak di saya"}</span></p>
        <div class="actions">${s.total > paid ? `<button class="small primary" data-act="salepay:${s.id}">Bayar</button>` : ""}
          <button class="small" data-go="sale:${s.id}">Rincian</button><button class="small" data-act="sale:${s.id}">Edit</button><button class="small danger" data-act="delsale:${s.id}">Hapus</button></div></section>`).join("")
        || '<p class="muted">Belum ada data.</p>'}</div>`;
  },
  atur() {
    const s = data.settings[0];
    return `<h1>Atur</h1><div class="cols">
      <section class="card"><h2>Saldo awal</h2><p class="muted">Uang yang sudah ada sebelum memakai aplikasi ini.<br>Kas ${rp(s.saldo_awal_kas)} · Bank ${rp(s.saldo_awal_bank)}</p><button data-act="saldo:">Ubah saldo awal</button></section>
      <section class="card"><h2>Pengguna</h2>${data.accounts.map(u => `<div class="row"><div>${esc(u.username)}${u.me ? " (Anda)" : ""}</div>${u.me ? "" : `<button class="small danger" data-act="deluser:${u.id}">Hapus</button>`}</div>`).join("")}<button data-act="adduser:">+ Pengguna</button></section>
      <section class="card"><h2>Akun saya</h2><div class="actions"><button data-act="pin:">Ganti PIN</button><button data-act="backup:">Unduh cadangan data</button><button class="danger" data-act="logout:">Keluar</button></div></section></div>`;
  }
};

// ---------- rincian ----------
const payRows = list => list.map(x => `<div class="row clickable" data-act="edit:${x.id}"><div>${tgl(x.date)}<small>${x.account === "kas" ? "Kas" : "Bank"}${x.note ? " · " + esc(x.note) : ""}</small></div><b class="end">${rp(x.amount)}</b></div>`).join("")
  || '<p class="muted">Belum ada pembayaran.</p>';
const details = {
  tenancy(id) {
    const t = data.tenancies.find(t => t.id === id), s = rent(t);
    const c = s.current;
    openModal(`${unitName(t.unit_id)} · ${t.tenant_name}`, `
      <p>${t.phone ? esc(t.phone) + "<br>" : ""}Total hutang: <b class="${s.debt ? "out" : "in"}">${rp(s.debt)}</b><br>
        ${c ? `Sewa ${bln(c.key)}: <b class="${c.left ? "warn" : "in"}">${c.left ? "kurang " + rp(c.left) : "lunas"}</b>` : "Tidak ada tagihan bulan ini"}
        ${s.advance.length ? `<br>Bayar di muka: ${s.advance.map(bln).join(", ")}` : ""}${s.surplus ? `<br>Lebih bayar: ${rp(s.surplus)}` : ""}</p>
      <div class="actions"><button class="small primary" data-act="pay:${t.id}">Bayar</button><button class="small" data-act="debt:${t.id}">Isi hutang</button>
        <button class="small" data-act="tenantedit:${t.id}">Edit penyewa</button>
        ${t.end_month ? "" : `<button class="small" data-act="moveout:${t.id}">Penyewa keluar</button>`}
        <button class="small danger" data-act="deltenant:${t.id}">Hapus</button></div>
      ${s.debtMonths.length ? `<h2 style="margin-top:14px">Bulan yang masih ada hutang</h2><div class="months">${s.debtMonths.map(d =>
        `<div class="month">${bln(d.m)}<br><b class="out">${rp(d.a)}</b></div>`).join("")}</div>` : ""}
      <h2 style="margin-top:14px">Riwayat pembayaran</h2>${payRows(data.transactions.filter(x => x.tenancy_id === id))}`);
  },
  sale(id) {
    const s = data.sales.find(s => s.id === id), paid = salePaid(s);
    openModal(`${s.house} · ${s.buyer_name}`, `<p>${s.phone ? esc(s.phone) + "<br>" : ""}Sisa hutang: <b>${rp(Math.max(s.total - paid, 0))}</b><br>
      Dibayar sebelum pakai aplikasi: ${rp(s.paid_before)}<br>${s.note ? esc(s.note) : ""}</p><h2>Riwayat pembayaran</h2>${payRows(data.transactions.filter(x => x.sale_id === id))}`);
  }
};

// ---------- form ----------
function txForm(type, old) {
  const linked = old && (old.tenancy_id || old.sale_id);
  const names = [...new Map(data.transactions.map(x => L.cleanName(x.person)).filter(Boolean).map(n => [n.toLowerCase(), n])).values()];
  const cats = [...new Set(data.transactions.map(x => L.cleanName(x.category)).filter(Boolean))];
  const list = (id, arr) => `<datalist id="${id}">${arr.map(n => `<option value="${esc(n)}">`).join("")}</datalist>`;
  const title = { masuk: "Pemasukan", keluar: "Pengeluaran", pindah: "Pindah Kas/Bank" }[type];
  formModal((old ? "Edit " : "") + (linked ? txTitle(old) : title),
    field("Tanggal", "date", old?.date ?? today(), 'type="date" required') +
    money("Jumlah (Rp)", "amount", old?.amount) +
    select(type === "pindah" ? "Dari" : type === "masuk" ? "Masuk ke" : "Dibayar dari", "account", accounts, old?.account) +
    (type === "pindah" || linked ? "" : field("Kategori (opsional)", "category", old?.category ?? "", 'list="cats"') + list("cats", cats)) +
    (type === "keluar" ? field("Untuk siapa (opsional)", "person", old?.person ?? "", 'list="people" autocomplete="off"') + list("people", names) : "") +
    field("Catatan (opsional)", "note", old?.note ?? ""),
    async f => {
      const person = L.cleanName(f.person);
      await save("transactions", {
        date: f.date, type, amount: need(num(f.amount), "Jumlah harus diisi."), account: f.account,
        category: L.cleanName(f.category) || null,
        person: names.find(n => n.toLowerCase() === person.toLowerCase()) || person || null,   // samakan ejaan nama
        note: f.note || null
      }, old?.id);
    }, old && (() => remove("transactions", old.id)));
}
function payForm(key, id, title, info, suggest) {
  formModal(title, `<p class="muted">${info}</p>` + field("Tanggal bayar", "date", today(), 'type="date" required') +
    money("Jumlah (boleh dicicil)", "amount", suggest || "") + select("Masuk ke", "account", accounts, "kas") + field("Catatan (opsional)", "note"),
    f => save("transactions", { date: f.date, type: "masuk", amount: need(num(f.amount), "Jumlah harus diisi."), account: f.account, note: f.note || null, [key]: id }));
}
function tenantForm(unitId, old) {
  const nowPrice = old ? L.priceAt(old.rates, L.mIndex(today())) : "";
  formModal(old ? "Edit penyewa" : `Penyewa baru · ${unitName(unitId)}`,
    field("Nama penyewa", "tenant_name", old?.tenant_name ?? "", "required") +
    field("No. HP (opsional)", "phone", old?.phone ?? "", 'type="tel"') +
    money("Harga sewa per bulan", "price", nowPrice) +
    (old ? field("Jika harga diubah, berlaku mulai", "from", today().slice(0, 7), 'type="month" required') : "") +
    field("Tanggal jatuh tempo tiap bulan (1-31)", "due_day", old?.due_day ?? new Date().getDate(), 'type="number" min="1" max="31" required') +
    field("Mulai sewa dari bulan", "start_month", (old?.start_month ?? today()).slice(0, 7), 'type="month" required'),
    async f => {
      const price = need(num(f.price), "Harga sewa harus diisi.");
      let rates = old ? old.rates : [{ from: f.start_month, price }];
      if (old && price !== nowPrice)
        rates = [...rates.filter(r => r.from < f.from), { from: f.from, price }];
      await save("tenancies", { unit_id: unitId, tenant_name: f.tenant_name.trim(), phone: f.phone || null,
        due_day: Number(f.due_day), start_month: f.start_month + "-01", rates }, old?.id);
    }, old && (() => remove("tenancies", old.id)), old && tenantWarning(old.id));
}

const actions = {
  tx: type => txForm(type),
  edit: id => { const x = data.transactions.find(x => x.id === id); txForm(x.type, x); },
  unit: id => {
    const u = data.units.find(u => u.id === id);
    formModal(u ? "Edit kontrakan" : "Kontrakan baru",
      field("Nama/nomor kontrakan", "name", u?.name ?? "", "required") + field("Keterangan (opsional)", "note", u?.note ?? ""),
      f => save("units", { name: f.name.trim(), note: f.note || null }, u?.id), u && (() => remove("units", u.id)), u && unitWarning(u.id));
  },
  tenant: unitId => tenantForm(unitId),
  tenantedit: id => { const t = data.tenancies.find(t => t.id === id); tenantForm(t.unit_id, t); },
  moveout: id => {
    const t = data.tenancies.find(t => t.id === id);
    formModal("Penyewa keluar", `<p class="muted">Kontrakan jadi kosong. Riwayat dan tunggakan tetap tersimpan.</p>` +
      field("Bulan terakhir yang ditagih", "end", today().slice(0, 7), `type="month" min="${t.start_month.slice(0, 7)}" required`),
      f => save("tenancies", { end_month: f.end + "-01" }, id));
  },
  pay: id => {
    const t = data.tenancies.find(t => t.id === id), s = rent(t);
    payForm("tenancy_id", id, `Bayar sewa · ${t.tenant_name}`,
      `Mengisi sewa bulan saat bayar dulu, sisanya mengurangi hutang. Hutang: ${rp(s.debt)}`,
      s.current?.left || s.debt || L.priceAt(t.rates, L.mIndex(today())));
  },
  debt: id => {
    const t = data.tenancies.find(t => t.id === id), before = rent(t).debtMonths;
    const thisMonth = today().slice(0, 7);
    const line = (m, a) => `<div class="debtrow"><input type="month" value="${m}" max="${L.mKey(L.mIndex(thisMonth) - 1)}" aria-label="Bulan" required>
      <input inputmode="numeric" data-money value="${a.toLocaleString("id-ID")}" aria-label="Jumlah" required>
      <button type="button" class="small danger" data-row="del" aria-label="Hapus bulan">×</button></div>`;
    formModal(`Hutang · ${t.tenant_name}`,
      `<p class="muted">Sewa yang belum lunas saat bulan berganti otomatis masuk di sini. Anda bisa menambah bulan lama, mengubah jumlah, atau menghapusnya.</p>
       <div id="debtrows">${before.map(d => line(d.m, d.a)).join("")}</div>
       <button type="button" data-row="add">+ Bulan</button><p>Total: <b id="debttotal"></b></p>`,
      async () => {
        const rows = new Map();
        for (const r of modal.querySelectorAll(".debtrow")) {
          const [m, a] = r.querySelectorAll("input");
          need(m.value < thisMonth, "Pilih bulan sebelum bulan ini. Sewa bulan ini sudah dihitung otomatis.");
          need(!rows.has(m.value), `Bulan ${bln(m.value)} diisi dua kali.`);
          rows.set(m.value, need(num(a.value), "Jumlah harus diisi."));
        }
        if (JSON.stringify([...rows].sort()) === JSON.stringify(before.map(d => [d.m, d.a]))) return;
        // bulan otomatis yang dihapus disimpan sebagai 0 agar tidak muncul lagi
        for (let i = L.autoFrom(t); i < L.mIndex(thisMonth); i++) if (!rows.has(L.mKey(i))) rows.set(L.mKey(i), 0);
        const stamp = Date.now();
        await save("tenancies", { debts: [...rows].sort().map(([m, a]) => ({ m, a, t: stamp })) }, id);
      });
    const form = modal.querySelector("form");
    const total = () => $("#debttotal").textContent = rp([...form.querySelectorAll(".debtrow [data-money]")].reduce((s, i) => s + num(i.value), 0));
    form.addEventListener("input", () => setTimeout(total));
    form.addEventListener("click", e => {
      const b = e.target.closest("[data-row]");
      if (!b) return;
      if (b.dataset.row === "del") b.closest(".debtrow").remove();
      else {
        const used = [...form.querySelectorAll(".debtrow [type=month]")].map(i => i.value);
        let i = L.mIndex(thisMonth) - 1;
        while (used.includes(L.mKey(i))) i--;
        $("#debtrows").insertAdjacentHTML("beforeend", line(L.mKey(i), L.priceAt(t.rates, i)));
      }
      total();
    });
    total();
  },
  delunit: id => destroy("units", id, unitWarning(id)),
  deltenant: id => destroy("tenancies", id, tenantWarning(id)),
  delsale: id => destroy("sales", id, saleWarning(id)),
  salepay: id => {
    const s = data.sales.find(s => s.id === id);
    payForm("sale_id", id, `Bayar rumah · ${s.buyer_name}`, `Sisa hutang: ${rp(s.total - salePaid(s))}`);
  },
  sale: id => {
    const s = data.sales.find(s => s.id === id);
    formModal(s ? "Edit data rumah" : "Pembeli baru",
      field("Nama pembeli", "buyer_name", s?.buyer_name ?? "", "required") + field("Rumah / blok", "house", s?.house ?? "", "required") +
      field("No. HP (opsional)", "phone", s?.phone ?? "", 'type="tel"') + money("Harga / total hutang", "total", s?.total) +
      money("Sudah dibayar sebelum pakai aplikasi", "paid_before", s?.paid_before ?? 0, false) +
      select("Sertifikat", "certificate_held", [["true", "Ada di saya"], ["false", "Tidak di saya"]], s?.certificate_held ?? true) +
      field("Catatan (mis. sertifikat dipegang siapa)", "note", s?.note ?? ""),
      f => save("sales", { buyer_name: f.buyer_name.trim(), house: f.house.trim(), phone: f.phone || null, total: need(num(f.total), "Harga harus diisi."),
        paid_before: num(f.paid_before), certificate_held: f.certificate_held === "true", note: f.note || null }, s?.id),
      s && (() => remove("sales", s.id)), s && saleWarning(s.id));
  },
  saldo: () => {
    const s = data.settings[0];
    formModal("Saldo awal", money("Kas (tunai)", "kas", s.saldo_awal_kas) + money("Bank", "bank", s.saldo_awal_bank),
      f => save("settings", { saldo_awal_kas: num(f.kas), saldo_awal_bank: num(f.bank) }, 1));
  },
  pin: () => formModal("Ganti PIN", field("PIN baru (minimal 6 angka)", "pin", "", 'type="password" inputmode="numeric" pattern="[0-9]{6,}" required') +
    field("Ulangi PIN baru", "again", "", 'type="password" inputmode="numeric" required'),
    async f => { need(f.pin === f.again, "PIN tidak sama."); await rpc("change_pin", { p_pin: f.pin }); }),
  adduser: () => formModal("Pengguna baru", `<p class="muted">Pengguna ini bisa melihat dan mengubah semua data.</p>` +
    field("Username", "username", "", 'autocapitalize="none" autocomplete="off" required') +
    field("PIN (6-12 angka)", "pin", "", 'type="password" inputmode="numeric" pattern="[0-9]{6,12}" autocomplete="new-password" required'),
    f => rpc("create_account", { p_username: f.username, p_pin: f.pin })),
  deluser: async id => {
    if (!confirm("Hapus pengguna ini?")) return;
    try { await rpc("delete_account", { p_id: id }); await load(); render(); toast("Pengguna dihapus"); }
    catch (e) { toast(e.message); }
  },
  backup: () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...data, accounts: undefined }, null, 2)], { type: "application/json" }));
    a.download = `cadangan-${today()}.json`; a.click(); URL.revokeObjectURL(a.href);
  },
  logout: async () => { try { await rpc("logout"); } finally { store.set(null); location.reload(); } }
};

// ---------- navigasi ----------
function render() {
  const page = pages[location.hash.slice(1)] ? location.hash.slice(1) : "dashboard";
  view.innerHTML = pages[page]();
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("active", a.hash === "#" + page));
}
document.addEventListener("click", e => {
  if (e.target.closest("[data-close]")) return modal.close();
  const el = e.target.closest("[data-act],[data-go]");
  if (!el) return;
  const [name, arg] = (el.dataset.act || el.dataset.go).split(":");
  (el.dataset.act ? actions : details)[name](arg);
});
document.addEventListener("change", e => {
  if (e.target.id === "fmode") filter.mode = e.target.value;
  else if (e.target.id === "fval" && e.target.value) {
    const v = e.target.value;
    filter.value = v.length === 10 ? v : v.length === 7 ? v + "-01" : v + filter.value.slice(4);
  } else return;
  render();
});
window.addEventListener("hashchange", () => { if (data) render(); });

let setup = false;   // true = belum ada akun sama sekali
async function showLogin(message = "") {
  $("#boot").hidden = true; $("#app").hidden = true; $("#login").hidden = false;
  try { setup = !(await rpc("has_account")); }
  catch (e) { message = "Tidak bisa terhubung ke database. Cek config.js dan supabase.sql. (" + e.message + ")"; }
  $("#loginHint").hidden = $("#againRow").hidden = !setup;
  $("#loginForm button").textContent = setup ? "Buat akun" : "Masuk";
  $("#loginError").textContent = message;
}
async function start() {
  try { await load(); $("#boot").hidden = true; $("#login").hidden = true; $("#app").hidden = false; render(); }
  catch (e) { await showLogin(e.message); }
}
$("#loginForm").onsubmit = async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), button = e.target.querySelector("button");
  button.disabled = true; $("#loginError").textContent = "";
  try {
    if (setup) { need(f.pin === f.again, "PIN tidak sama."); await rpc("create_account", { p_username: f.username, p_pin: f.pin }); setup = false; }
    const res = await rpc("login", { p_username: f.username, p_pin: f.pin });
    need(res.token, res.error);
    store.set(res.token); connect(res.token); e.target.reset(); await start();
  } catch (err) { $("#loginError").textContent = err.message; }
  button.disabled = false;
};
store.get() ? start() : showLogin();
})();

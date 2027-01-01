// Perhitungan tagihan sewa & rekap. Tidak menyentuh tampilan maupun database.
(function (root) {
  const pad = n => String(n).padStart(2, "0");
  const mIndex = s => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;   // "2026-02-..." -> angka
  const mKey = i => `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
  const dueDate = (i, day) => {
    const y = Math.floor(i / 12), m = i % 12;
    return `${mKey(i)}-${pad(Math.min(day, new Date(y, m + 1, 0).getDate()))}`;
  };
  const priceAt = (rates, i) => {
    const sorted = [...rates].sort((a, b) => a.from.localeCompare(b.from));
    let price = sorted[0].price;
    for (const r of sorted) if (mIndex(r.from) <= i) price = r.price;
    return price;
  };

  // Hutang otomatis dihitung sejak penyewa dicatat di aplikasi (paling awal Des 2026).
  // Bulan yang lebih lama diisi manual.
  function autoFrom(t) {
    const d = new Date(t.created_at || Date.now());
    return Math.max(mIndex(t.start_month), d.getFullYear() * 12 + d.getMonth(), mIndex("2026-12"));
  }

  // Uang mengisi sewa bulan saat membayar dulu, lalu hutang dari bulan terbaru ke yang lama,
  // sisanya bayar di muka. Koreksi manual (t.debts) berlaku sebagai posisi hutang pada t.debt_at.
  function rentStatus(t, payments, today) {
    const start = mIndex(t.start_month);
    const end = t.end_month ? mIndex(t.end_month) : Infinity;
    const auto = autoFrom(t), now = mIndex(today);
    const since = Date.parse(t.debt_at || 0);
    const paid = new Map(), manual = new Map();
    const inRent = i => i >= start && i <= end;
    const room = i => manual.has(i) ? manual.get(i) : inRent(i) ? priceAt(t.rates, i) - (paid.get(i) || 0) : 0;
    let surplus = 0;
    const apply = p => {
      let rest = Number(p.amount);
      const pay = i => {
        const take = Math.min(rest, room(i));
        if (take <= 0) return;
        if (manual.has(i)) manual.set(i, manual.get(i) - take); else paid.set(i, (paid.get(i) || 0) + take);
        rest -= take;
      };
      const m = mIndex(p.date);
      pay(m);
      const owed = new Set([...manual.keys()].filter(i => i < m));
      for (let i = auto; i < m && i <= end; i++) owed.add(i);
      [...owed].sort((a, b) => b - a).forEach(pay);
      for (let i = Math.max(m + 1, start), n = 0; i <= end && rest > 0 && n < 600; i++, n++) pay(i);
      surplus += rest;
    };
    const sorted = [...payments].sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
    sorted.filter(p => Date.parse(p.created_at) < since).forEach(apply);
    for (const d of t.debts || []) manual.set(mIndex(d.m), Number(d.a));
    sorted.filter(p => !(Date.parse(p.created_at) < since)).forEach(apply);

    const owed = new Set([...manual.keys()].filter(i => i < now));
    for (let i = auto; i < now && i <= end; i++) owed.add(i);
    const debtMonths = [...owed].sort((a, b) => a - b).map(i => ({ m: mKey(i), a: room(i) })).filter(d => d.a > 0);

    let current = null;
    if (inRent(now)) {
      const price = priceAt(t.rates, now), left = Math.max(room(now), 0), due = dueDate(now, t.due_day);
      current = { key: mKey(now), price, paid: price - left, left, due, overdue: left > 0 && today > due };
    }
    const advance = [...paid.keys()].filter(i => i > now).sort((a, b) => a - b).map(mKey);
    return { current, debt: debtMonths.reduce((s, d) => s + d.a, 0), debtMonths, surplus, advance };
  }

  const total = (list, type) => list.filter(x => x.type === type).reduce((s, x) => s + Number(x.amount), 0);

  function balances(settings, tx) {
    const b = { kas: Number(settings.saldo_awal_kas), bank: Number(settings.saldo_awal_bank) };
    for (const x of tx) {
      const a = Number(x.amount);
      if (x.type === "masuk") b[x.account] += a;
      else if (x.type === "keluar") b[x.account] -= a;
      else { b[x.account] -= a; b[x.account === "kas" ? "bank" : "kas"] += a; }
    }
    return b;
  }

  // Nama sama (beda huruf besar/spasi) digabung
  const cleanName = s => (s || "").trim().replace(/\s+/g, " ");
  function byPerson(tx) {
    const map = new Map();
    for (const x of tx) {
      const name = cleanName(x.person);
      if (x.type !== "keluar" || !name) continue;
      const key = name.toLowerCase();
      const row = map.get(key) || { name, total: 0, count: 0 };
      row.total += Number(x.amount); row.count++;
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }

  const api = { mIndex, mKey, dueDate, priceAt, autoFrom, rentStatus, total, balances, byPerson, cleanName };
  if (typeof module !== "undefined") module.exports = api; else root.Logic = api;
})(this);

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

  // Uang mengisi sewa bulan saat membayar dulu. Sisanya mengurangi hutang per bulan yang diisi manual,
  // dari bulan terbaru ke yang lama (hanya oleh pembayaran sesudah daftar itu diisi), lalu bayar di muka.
  function rentStatus(t, payments, today) {
    const start = mIndex(t.start_month);
    const end = t.end_month ? mIndex(t.end_month) : Infinity;
    const since = Date.parse(t.debt_at || 0);
    const paid = new Map();
    const debts = new Map();
    for (const d of t.debts || []) debts.set(mIndex(d.m), (debts.get(mIndex(d.m)) || 0) + Number(d.a));
    const debtOrder = [...debts.keys()].sort((a, b) => b - a);
    let surplus = 0;
    const sorted = [...payments].sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
    for (const p of sorted) {
      let rest = Number(p.amount);
      const fill = i => {
        if (i < start || i > end) return;
        const take = Math.min(rest, priceAt(t.rates, i) - (paid.get(i) || 0));
        if (take > 0) { paid.set(i, (paid.get(i) || 0) + take); rest -= take; }
      };
      const m = mIndex(p.date);
      if (!debts.has(m)) fill(m);          // bulan yang sudah ada di daftar hutang dibayar lewat daftar itu
      if (Date.parse(p.created_at) >= since) for (const i of debtOrder) {
        const cut = Math.min(rest, debts.get(i)); debts.set(i, debts.get(i) - cut); rest -= cut;
      }
      for (let i = Math.max(m + 1, start), n = 0; i <= end && rest > 0 && n < 600; i++, n++) fill(i);
      surplus += rest;
    }
    const now = mIndex(today);
    let current = null;
    if (now >= start && now <= end) {
      const price = priceAt(t.rates, now), got = paid.get(now) || 0, due = dueDate(now, t.due_day);
      current = { key: mKey(now), price, paid: got, left: Math.max(price - got, 0), due, overdue: got < price && today > due };
    }
    const advance = [...paid.keys()].filter(i => i > now).sort((a, b) => a - b).map(mKey);
    const debtMonths = [...debts].filter(([, a]) => a > 0).sort((a, b) => a[0] - b[0]).map(([i, a]) => ({ m: mKey(i), a }));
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

  const api = { mIndex, mKey, dueDate, priceAt, rentStatus, total, balances, byPerson, cleanName };
  if (typeof module !== "undefined") module.exports = api; else root.Logic = api;
})(this);

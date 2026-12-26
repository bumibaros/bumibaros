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

  // Aturan: uang mengisi bulan saat membayar dulu, lalu mundur ke bulan-bulan sebelumnya
  // yang belum lunas; kalau masih sisa, dianggap bayar di muka bulan berikutnya.
  function schedule(t, payments, today) {
    const start = mIndex(t.start_month);
    const end = t.end_month ? mIndex(t.end_month) : Infinity;
    const paid = new Map();
    let surplus = 0, last = start - 1;
    const sorted = [...payments].sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
    for (const p of sorted) {
      let rest = Number(p.amount);
      const fill = i => {
        const take = Math.min(rest, priceAt(t.rates, i) - (paid.get(i) || 0));
        if (take > 0) { paid.set(i, (paid.get(i) || 0) + take); rest -= take; last = Math.max(last, i); }
      };
      const pm = mIndex(p.date);
      for (let i = Math.min(pm, end); i >= start && rest > 0; i--) fill(i);
      for (let i = Math.max(pm + 1, start), n = 0; i <= end && rest > 0 && n < 600; i++, n++) fill(i);
      surplus += rest;
    }
    const now = mIndex(today);
    const until = Math.max(Math.min(now, end), last);
    const months = [];
    for (let i = start; i <= until; i++) {
      const price = priceAt(t.rates, i), got = paid.get(i) || 0, due = dueDate(i, t.due_day);
      months.push({
        key: mKey(i), price, paid: got, left: Math.max(price - got, 0), due,
        status: got >= price ? "lunas" : got > 0 ? "sebagian" : "belum",
        overdue: got < price && today > due
      });
    }
    return {
      months, surplus,
      arrears: months.filter(m => m.overdue).reduce((s, m) => s + m.left, 0),
      arrearMonths: months.filter(m => m.overdue),
      current: months.find(m => m.key === mKey(now)) || null
    };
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

  const api = { mIndex, mKey, dueDate, priceAt, schedule, total, balances, byPerson, cleanName };
  if (typeof module !== "undefined") module.exports = api; else root.Logic = api;
})(this);

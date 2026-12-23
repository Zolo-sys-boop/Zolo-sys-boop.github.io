/* KardMarket catalogue — deterministic, seeded. Loads before app.js.
   To delist an item permanently: add its id to DELIST (one per line). */
(function () {
  'use strict';

  /* ---------- seeded prng (mulberry32) ---------- */
  function mul32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = mul32(20260214);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const pad = (n, w) => String(n).padStart(w, '0');

  /* ---------- luhn check digit ---------- */
  function luhnDigit(partial) {
    let sum = 0, dbl = true;
    for (let i = partial.length - 1; i >= 0; i--) {
      let d = +partial[i];
      if (dbl) { d *= 2; if (d > 9) d -= 9; }
      dbl = !dbl;
      sum += d;
    }
    return (10 - (sum % 10)) % 10;
  }

  /* ---------- delist list ---------- */
  const DELIST = [
    /* 'c7', 'c22', 'f3', 'r6', 'p11' */
  ];

  /* ---------- bin table ---------- */
  const BINS = [
    ['414720', 'Chase', 'US', 'United States'],
    ['480151', 'Bank of America', 'US', 'United States'],
    ['402400', 'Wells Fargo', 'US', 'United States'],
    ['542418', 'Citi', 'US', 'United States'],
    ['517805', 'Capital One', 'US', 'United States'],
    ['426684', 'US Bank', 'US', 'United States'],
    ['400562', 'PNC', 'US', 'United States'],
    ['451784', 'TD Bank', 'US', 'United States'],
    ['492910', 'Barclays', 'UK', 'United Kingdom'],
    ['400506', 'HSBC UK', 'UK', 'United Kingdom'],
    ['453978', 'Lloyds', 'UK', 'United Kingdom'],
    ['540629', 'NatWest', 'UK', 'United Kingdom'],
    ['535522', 'Monzo', 'UK', 'United Kingdom'],
    ['414709', 'Revolut', 'UK', 'United Kingdom'],
    ['451235', 'RBC', 'CA', 'Canada'],
    ['450003', 'TD Canada', 'CA', 'Canada'],
    ['453913', 'Scotiabank', 'CA', 'Canada'],
    ['517161', 'BMO', 'CA', 'Canada'],
    ['450009', 'CIBC', 'CA', 'Canada'],
    ['456457', 'CommBank', 'AU', 'Australia'],
    ['456456', 'Westpac', 'AU', 'Australia'],
    ['453930', 'ANZ', 'AU', 'Australia'],
    ['455619', 'NAB', 'AU', 'Australia'],
    ['491647', 'Deutsche Bank', 'DE', 'Germany'],
    ['402311', 'Commerzbank', 'DE', 'Germany'],
    ['545356', 'Sparkasse', 'DE', 'Germany'],
    ['535385', 'N26', 'DE', 'Germany'],
    ['497404', 'BNP Paribas', 'FR', 'France'],
    ['497010', 'Societe Generale', 'FR', 'France'],
    ['439174', 'ING', 'NL', 'Netherlands'],
    ['542328', 'Rabobank', 'NL', 'Netherlands'],
    ['517055', 'Itau', 'BR', 'Brazil'],
    ['451677', 'Bradesco', 'BR', 'Brazil']
  ];

  const brandOf = (d) => (d === '4' ? 'Visa' : d === '5' ? 'Mastercard' : d === '3' ? 'Amex' : d === '6' ? 'Discover' : 'Unknown');

  /* ---------- cards ---------- */
  const TYPES = [];
  for (let i = 0; i < 48; i++) TYPES.push('non-vbv');
  for (let i = 0; i < 8; i++) TYPES.push('vbv');
  for (let i = 0; i < 2; i++) TYPES.push('non-msc');
  for (let i = TYPES.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = TYPES[i]; TYPES[i] = TYPES[j]; TYPES[j] = t;
  }

  const cards = [];
  for (let i = 0; i < 58; i++) {
    const b = BINS[i % BINS.length];
    const type = TYPES[i];
    const body = pad(ri(0, 999999999), 9);
    const pan = b[0] + body + luhnDigit(b[0] + body);
    const base = type === 'non-vbv' ? ri(14, 52) : type === 'vbv' ? ri(7, 19) : ri(4, 11);
    const bump = (b[2] === 'BR' || b[2] === 'DE') ? 2 : 0;
    cards.push({
      id: 'c' + (i + 1),
      kind: 'cards',
      pan: pan,
      bin: b[0],
      brand: brandOf(b[0][0]),
      bank: b[1],
      cc: b[2],
      country: b[3],
      type: type,
      exp: pad(ri(1, 12), 2) + '/' + ri(27, 31),
      stock: rnd() < 0.14 ? 0 : ri(1, 13),
      price: +(base + bump + (rnd() * 0.9)).toFixed(2),
      added: 58 - i
    });
  }

  /* ---------- fullz ---------- */
  const FZ = [
    ['Darnell Whitaker', '4418 Bellmead St', 'Houston', 'TX', '77020', '1987-04-12', 'TX', 782, 3],
    ['Marisol Vega', '2210 W Camelback Rd', 'Phoenix', 'AZ', '85015', '1991-09-03', 'AZ', 641, 1],
    ['Curtis Brannigan', '88 E Whittier St', 'Columbus', 'OH', '43206', '1979-01-27', 'OH', 574, 2],
    ['Tanya Prewitt', '1329 S Mint St', 'Charlotte', 'NC', '28203', '1984-11-19', 'NC', 703, 1],
    ['Ellis Nakamura', '740 N Grant St', 'Denver', 'CO', '80203', '1993-06-08', 'CO', 689, 3],
    ['Bianca Toliver', '310 4th Ave S', 'Nashville', 'TN', '37201', '1988-02-14', 'TN', 612, 2],
    ['Roland Deakins', '1621 SW Morrison St', 'Portland', 'OR', '97205', '1975-08-30', 'OR', 658, 3],
    ['Priya Raghunathan', '505 E Jackson St', 'Tampa', 'FL', '33602', '1990-12-05', 'FL', 741, 1]
  ];
  const BANDS = ['580-619', '620-659', '660-699', '700-749', '750-799'];
  const fullz = FZ.map((f, i) => ({
    id: 'f' + (i + 1),
    kind: 'fullz',
    name: f[0],
    addr: f[1],
    city: f[2],
    st: f[3],
    zip: f[4],
    dob: f[5],
    ssn: f[6] + '-' + pad(ri(10, 99), 2) + '-' + pad(ri(1000, 9999), 4),
    mmn: pick(['Reyes', 'Calloway', 'Boone', 'Hargrove', 'Delgado', 'Pratt']),
    band: BANDS[Math.min(4, Math.max(0, 4 - f[8]))],
    dl: f[8] >= 2 ? 'yes' : 'no',
    cc: 'US',
    country: 'United States',
    stock: ri(1, 6),
    price: +(22 + i * 3.5 + rnd() * 6).toFixed(2),
    added: 40 - i
  }));

  /* ---------- rdp ---------- */
  const RD = [
    ['Contabo', 'VPS S', 8, 'Windows Server 2022', 'St. Louis, US'],
    ['Hetzner', 'CX32', 8, 'Windows Server 2019', 'Nuremberg, DE'],
    ['OVHcloud', 'VPS-2', 4, 'Windows Server 2022', 'Beauharnois, CA'],
    ['Vultr', 'High Freq 2G', 4, 'Windows Server 2019', 'Atlanta, US'],
    ['RackNerd', 'KVM 3G', 6, 'Windows Server 2022', 'Los Angeles, US'],
    ['Linode', 'Dedicated 8G', 16, 'Windows Server 2022', 'London, UK'],
    ['DigitalOcean', 'Premium 4G', 8, 'Windows Server 2019', 'Amsterdam, NL'],
    ['Hostinger', 'KVM 2', 8, 'Windows Server 2022', 'Portsmouth, UK']
  ];
  const rdp = RD.map((r, i) => ({
    id: 'r' + (i + 1),
    kind: 'rdp',
    host: r[0],
    plan: r[1],
    ram: r[2],
    os: r[3],
    loc: r[4],
    stock: ri(1, 9),
    price: +(6 + (r[2] / 16) * 8 + rnd() * 2).toFixed(2),
    added: 30 - i
  }));

  /* ---------- proxies ---------- */
  const PX = [
    ['ISP', 'SOCKS5', 'Chicago', 'IL', 'US', 25, '1 Gbps'],
    ['Residential', 'HTTP', 'Dallas', 'TX', 'US', 50, '500 Mbps'],
    ['Datacenter', 'SOCKS5', 'Atlanta', 'GA', 'US', 100, '10 Gbps'],
    ['ISP', 'SOCKS5', 'Seattle', 'WA', 'US', 20, '1 Gbps'],
    ['Mobile', 'HTTP', 'Miami', 'FL', 'US', 12, '4G LTE'],
    ['Residential', 'SOCKS5', 'Boston', 'MA', 'US', 40, '300 Mbps'],
    ['Datacenter', 'HTTP', 'Las Vegas', 'NV', 'US', 80, '10 Gbps'],
    ['ISP', 'SOCKS5', 'San Jose', 'CA', 'US', 30, '1 Gbps'],
    ['Residential', 'HTTP', 'Amsterdam', 'NH', 'NL', 45, '500 Mbps'],
    ['Datacenter', 'SOCKS5', 'Frankfurt', 'HE', 'DE', 90, '10 Gbps'],
    ['ISP', 'SOCKS5', 'London', 'ENG', 'UK', 18, '1 Gbps'],
    ['Mobile', 'HTTP', 'Singapore', 'SG', 'SG', 10, '5G']
  ];
  const proxies = PX.map((p, i) => ({
    id: 'p' + (i + 1),
    kind: 'proxies',
    ptype: p[0],
    proto: p[1],
    city: p[2],
    st: p[3],
    cc: p[4],
    ips: p[5],
    speed: p[6],
    stock: ri(1, 7),
    price: +(44 + i * 7.2 + rnd() * 9).toFixed(2),
    added: 24 - i
  }));

  const all = { cards: cards, fullz: fullz, rdp: rdp, proxies: proxies };
  for (const k in all) all[k] = all[k].filter((x) => DELIST.indexOf(x.id) === -1);

  window.KM_DATA = all;
  window.KM_SEED = 20260214;
})();

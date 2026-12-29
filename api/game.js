import { randomInt, randomUUID } from 'node:crypto';
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

// Kartu 0-51: rank = c % 13 (0 = As), jenis = floor(c / 13)
// joker = rank (0-12) yang jadi joker di ronde ini
export function isMeld(m, joker) {
  if (m.length < 3 || m.length > 13) return false;
  const n = m.filter(c => c % 13 !== joker);
  if (!n.length) return true;
  if (m.length <= 4 && n.every(c => c % 13 === n[0] % 13)) return true;
  if (!n.every(c => Math.floor(c / 13) === Math.floor(n[0] / 13))) return false;
  return [false, true].some(aceHigh => {
    const r = n.map(c => (aceHigh && c % 13 === 0 ? 13 : c % 13));
    return new Set(r).size === r.length && Math.max(...r) - Math.min(...r) < m.length;
  });
}
function allMelded(cards, joker) {
  if (!cards.length) return true;
  const [first, ...rest] = cards;
  for (let mask = 1; mask < 1 << rest.length; mask++) {
    const meld = [first, ...rest.filter((_, i) => mask & (1 << i))];
    if (isMeld(meld, joker) && allMelded(rest.filter((_, i) => !(mask & (1 << i))), joker)) return true;
  }
  return false;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function deal(g) {
  g.deck = shuffle([...Array(52).keys()]);
  g.players.forEach(p => (p.hand = g.deck.splice(0, 7)));
  g.joker = g.deck.pop();
  Object.assign(g, { pile: [g.deck.pop()], turn: randomInt(g.players.length), drawn: false, taken: null, winner: null });
}
function view(g, me) {
  return {
    code: g.code, me, joker: g.joker ?? null, turn: g.turn, drawn: g.drawn, winner: winner: g.winner ?? null, started: !!g.deck,
    deck: g.deck?.length || 0, top: g.pile?.at(-1) ?? null, hand: g.players[me].hand,
    players: g.players.map(p => ({ name: p.name, count: p.hand.length, score: p.score || 0, hand: g.winner !== null ? p.hand : null }))
  };
}
function act(g, me, { action, card }) {
  if (action === 'start') {
    if (me !== 0) throw new Error('Hanya pembuat room yang bisa membagi kartu.');
    if (g.players.length < 2) throw new Error('Minimal 2 pemain.');
    if (g.deck && g.winner === null) throw new Error('Permainan masih berjalan.');
    return deal(g);
  }
  if (!g.deck || g.winner !== null || g.turn !== me) throw new Error('Belum giliranmu.');
  const hand = g.players[me].hand;
  if (action === 'draw' || action === 'take') {
    if (g.drawn) throw new Error('Kamu sudah mengambil kartu.');
    if (action === 'take') {
      if (!g.pile.length) throw new Error('Buangan kosong.');
      g.taken = g.pile.pop();
      hand.push(g.taken);
    } else {
      // Dek habis: kocok ulang buangan, sisakan kartu teratas
      if (!g.deck.length) g.deck = shuffle(g.pile.splice(0, g.pile.length - 1));
      hand.push(g.deck.pop());
    }
    g.drawn = true;
  } else if (action === 'discard' || action === 'win') {
    if (!g.drawn) throw new Error('Ambil kartu dulu.');
    const i = hand.indexOf(card);
    if (i < 0) throw new Error('Pilih satu kartu untuk dibuang.');
    if (card === g.taken) throw new Error('Kartu dari buangan tidak boleh langsung dibuang.');
    const rest = hand.filter(c => c !== card);
    if (action === 'win' && !allMelded(rest, g.joker % 13)) throw new Error('Kartumu belum jadi semua.');
    g.players[me].hand = rest;
    const p = g.players[me], j = g.joker % 13;
    const nilai = j === 0 ? 500 : j >= 10 ? 100 : 50;
    if (card % 13 === j) p.score = (p.score || 0) - nilai; // denda buang joker
    if (action === 'win') p.score = (p.score || 0) + nilai * rest.filter(c => c % 13 === j).length;
    g.pile.push(card);
    g.drawn = false;
    g.taken = null;
    if (action === 'win') g.winner = me;
    else g.turn = (g.turn + 1) % g.players.length;
  } else throw new Error('Aksi tidak dikenal.');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  let lock, owner = randomUUID();
  try {
    if (!URL_ || !TOKEN) throw new Error('Database Redis belum dihubungkan di Vercel.');
    const body = req.body || {};
    const { action, token } = body;
    const code = action === 'create' ? randomUUID().slice(0, 6).toUpperCase() : String(body.code || '').toUpperCase();
    const key = `ceki:${code}`;
    if (action !== 'state') {
      if (!(await redis('SET', `${key}:lock`, owner, 'NX', 'EX', 10))) throw new Error('Meja sedang sibuk, coba lagi.');
      lock = `${key}:lock`;
    }
    const raw = await redis('GET', key);
    const g = action === 'create' ? { code, players: [] } : raw && JSON.parse(raw);
    if (!g) throw new Error('Room tidak ditemukan.');
    let me = g.players.findIndex(p => p.token === token);
    let newToken;
    if (action === 'create' || action === 'join') {
      if (g.deck) throw new Error('Permainan sudah dimulai.');
      if (g.players.length >= 4) throw new Error('Room penuh.');
      newToken = randomUUID();
      me = g.players.push({ name: String(body.name || 'Pemain').slice(0, 16), token: newToken, hand: [] }) - 1;
    } else {
      if (me < 0) throw new Error('Kamu bukan pemain di room ini.');
      if (action !== 'state') act(g, me, body);
    }
    if (action !== 'state') await redis('SET', key, JSON.stringify(g), 'EX', 86400);
    res.json({ ...view(g, me), token: newToken });
  } catch (e) {
    res.status(400).json({ error: e.message });
  } finally {
    if (lock) await redis('EVAL', "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", 1, lock, owner);
  }
}

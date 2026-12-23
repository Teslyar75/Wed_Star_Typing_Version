/** random.Random(строка) из Python — тот же сид даёт ту же планету, что и на десктопе. */

const K: number[] = [];
const H0: number[] = [];
{
  // Константы SHA-512: дробные части корней простых чисел, точной целой арифметикой.
  const primes: number[] = [];
  for (let n = 2; primes.length < 80; n++) if (primes.every((p) => n % p)) primes.push(n);
  const M = (1n << 64n) - 1n;
  const root = (v: bigint, k: bigint) => {
    let x = 1n << (BigInt(v.toString(2).length) / k + 1n);
    for (;;) {
      const y = ((k - 1n) * x + v / x ** (k - 1n)) / k;
      if (y >= x) return x;
      x = y;
    }
  };
  primes.forEach((p, i) => {
    const c = root(BigInt(p) << 192n, 3n) & M;
    K.push(Number(c >> 32n) | 0, Number(c & 0xffffffffn) | 0);
    if (i < 8) {
      const h = root(BigInt(p) << 128n, 2n) & M;
      H0.push(Number(h >> 32n) | 0, Number(h & 0xffffffffn) | 0);
    }
  });
}

/** SHA-512 на 32-битных половинках (без BigInt — быстро и на слабой машине). */
export function sha512(msg: Uint8Array): Uint8Array {
  const len = (((msg.length + 16) >> 7) + 1) << 7;
  const buf = new Uint8Array(len);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(len - 4, msg.length * 8);
  const h = H0.slice();
  const w = new Int32Array(160);
  for (let off = 0; off < len; off += 128) {
    for (let i = 0; i < 32; i++) w[i] = dv.getInt32(off + i * 4);
    for (let i = 32; i < 160; i += 2) {
      const ah = w[i - 30]!, al = w[i - 29]!, bh = w[i - 4]!, bl = w[i - 3]!;
      const s0h = ((ah >>> 1) | (al << 31)) ^ ((ah >>> 8) | (al << 24)) ^ (ah >>> 7);
      const s0l = ((al >>> 1) | (ah << 31)) ^ ((al >>> 8) | (ah << 24)) ^ ((al >>> 7) | (ah << 25));
      const s1h = ((bh >>> 19) | (bl << 13)) ^ ((bl >>> 29) | (bh << 3)) ^ (bh >>> 6);
      const s1l = ((bl >>> 19) | (bh << 13)) ^ ((bh >>> 29) | (bl << 3)) ^ ((bl >>> 6) | (bh << 26));
      const lo = (w[i - 31]! >>> 0) + (s0l >>> 0) + (w[i - 13]! >>> 0) + (s1l >>> 0);
      w[i + 1] = lo;
      w[i] = w[i - 32]! + s0h + w[i - 14]! + s1h + Math.floor(lo / 4294967296);
    }
    const v = Int32Array.from(h);
    for (let i = 0; i < 160; i += 2) {
      const eh = v[8]!, el = v[9]!, ah = v[0]!, al = v[1]!;
      const S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & v[10]!) ^ (~eh & v[12]!), chl = (el & v[11]!) ^ (~el & v[13]!);
      const t1l = (v[15]! >>> 0) + (S1l >>> 0) + (chl >>> 0) + (K[i + 1]! >>> 0) + (w[i + 1]! >>> 0);
      const t1h = (v[14]! + S1h + chh + K[i]! + w[i]! + Math.floor(t1l / 4294967296)) | 0;
      const S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const mh = (ah & v[2]!) ^ (ah & v[4]!) ^ (v[2]! & v[4]!), ml = (al & v[3]!) ^ (al & v[5]!) ^ (v[3]! & v[5]!);
      const t2l = (S0l >>> 0) + (ml >>> 0);
      const t2h = S0h + mh + Math.floor(t2l / 4294967296);
      v.copyWithin(2, 0, 14);
      const nel = (v[9]! >>> 0) + (t1l >>> 0);
      v[8] = v[8]! + t1h + Math.floor(nel / 4294967296);
      v[9] = nel;
      const nal = (t1l >>> 0) + (t2l >>> 0);
      v[0] = t1h + t2h + Math.floor(nal / 4294967296);
      v[1] = nal;
    }
    for (let i = 0; i < 16; i += 2) {
      const lo = (h[i + 1]! >>> 0) + (v[i + 1]! >>> 0);
      h[i] = (h[i]! + v[i]! + Math.floor(lo / 4294967296)) | 0;
      h[i + 1] = lo | 0;
    }
  }
  const out = new Uint8Array(64);
  const od = new DataView(out.buffer);
  h.forEach((x, i) => od.setInt32(i * 4, x));
  return out;
}

const N = 624;
const mt = new Uint32Array(N); // общий буфер: генератор живёт одну функцию
const enc = new TextEncoder();

export class PyRandom {
  private s: Uint32Array;
  private i = N;

  constructor(seed: string) {
    const b = enc.encode(seed);
    const all = new Uint8Array(b.length + 64);
    all.set(b);
    all.set(sha512(b), b.length);
    // число от старшего байта, ключ — 32-битные слова от младшего
    const key: number[] = [];
    for (let e = all.length; e > 0; e -= 4) {
      let v = 0;
      for (let j = Math.max(0, e - 4); j < e; j++) v = (v << 8) | all[j]!;
      key.push(v >>> 0);
    }
    while (key.length > 1 && key[key.length - 1] === 0) key.pop();
    const s = (this.s = mt);
    s[0] = 19650218;
    for (let k = 1; k < N; k++) s[k] = Math.imul(1812433253, s[k - 1]! ^ (s[k - 1]! >>> 30)) + k;
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k; k--) {
      s[i] = (s[i]! ^ Math.imul(s[i - 1]! ^ (s[i - 1]! >>> 30), 1664525)) + key[j]! + j;
      if (++i >= N) { s[0] = s[N - 1]!; i = 1; }
      if (++j >= key.length) j = 0;
    }
    for (let k = N - 1; k; k--) {
      s[i] = (s[i]! ^ Math.imul(s[i - 1]! ^ (s[i - 1]! >>> 30), 1566083941)) - i;
      if (++i >= N) { s[0] = s[N - 1]!; i = 1; }
    }
    s[0] = 0x80000000;
  }

  private u32(): number {
    const s = this.s;
    if (this.i >= N) {
      for (let k = 0; k < N; k++) {
        const y = (s[k]! & 0x80000000) | (s[(k + 1) % N]! & 0x7fffffff);
        s[k] = s[(k + 397) % N]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.i = 0;
    }
    let y = s[this.i++]!;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    return (y ^ (y >>> 18)) >>> 0;
  }

  random(): number {
    const a = this.u32() >>> 5;
    const b = this.u32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** rng.choice(items) */
  choice<T>(items: readonly T[]): T {
    const bits = 32 - Math.clz32(items.length);
    let r = this.u32() >>> (32 - bits);
    while (r >= items.length) r = this.u32() >>> (32 - bits);
    return items[r]!;
  }

  /** rng.choices(items, weights)[0] */
  weighted<T>(items: readonly T[], weights: readonly number[]): T {
    const total = weights.reduce((a, b) => a + b, 0);
    const x = this.random() * total;
    let acc = 0;
    for (let i = 0; i < items.length - 1; i++) {
      acc += weights[i]!;
      if (x < acc) return items[i]!;
    }
    return items[items.length - 1]!;
  }
}

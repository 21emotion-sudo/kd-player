// 대화방 바깥 열쇠를 잠그는 열쇠 (화면의 window.KDP_VKEY · 안드로이드 앱의 VaultKey 와 같은 약속).
// 열쇠마다 파일 하나, 윈도우 보관함(DPAPI) · 맥 키체인으로 잠가 둠. 파일을 지우면 그 열쇠로 잠근 것은 다시 열 수 없음.
const crypto = require('crypto'), fs = require('fs/promises'), path = require('path');
const okId = v => typeof v === 'string' && /^mnv[0-9a-f]{32}$/.test(v), okT = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n && /^[A-Za-z0-9+/=]+$/.test(v);
const err = c => Object.assign(new Error(c), { code: c });
/** box: { available(), lock(글) → Buffer, open(Buffer) → 글 } */
module.exports = (dir, box) => {
  const file = id => { if (!okId(id)) throw err('BAD_ID'); return path.join(dir, id); };
  async function key(id) {
    let b; try { b = await fs.readFile(file(id)); } catch (e) { throw e.code === 'ENOENT' ? err('NO_KEY') : e; }   // 못 읽은 것과 없는 것은 다름: 없을 때만 NO_KEY (화면이 '잃어버림'으로 봄)
    const k = Buffer.from(await box.open(b), 'base64'); if (k.length !== 32) throw err('FAIL'); return k;
  }
  return {
    available: async () => { try { return !!await box.available(); } catch (e) { return false; } },
    async make(id) {
      const f = file(id); if (!await box.available()) throw err('FAIL'); await fs.mkdir(dir, { recursive: true });
      const b = await box.lock(crypto.randomBytes(32).toString('base64')), h = await fs.open(f, 'wx', 0o600);   // 이미 있으면 실패 (덮어쓰지 않음)
      try { await h.writeFile(b); await h.sync(); } finally { await h.close(); } return true;
    },
    async wrap(id, t) {
      if (!okT(t, 4096)) throw err('BAD'); const k = await key(id), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv); c.setAAD(Buffer.from(id));
      const x = Buffer.concat([Buffer.from([1]), iv, c.update(t, 'utf8'), c.final(), c.getAuthTag()]); k.fill(0); return x.toString('base64');
    },
    async unwrap(id, w) {
      if (!okT(w, 8192)) throw err('BAD'); const b = Buffer.from(w, 'base64'); if (b.length < 30 || b[0] !== 1) throw err('BAD');
      const k = await key(id), d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(1, 13), { authTagLength: 16 }); d.setAAD(Buffer.from(id)); d.setAuthTag(b.subarray(-16));
      try { return Buffer.concat([d.update(b.subarray(13, -16)), d.final()]).toString('utf8'); } finally { k.fill(0); }
    },
    drop: async id => { await fs.rm(file(id), { force: true }); return true; },
    list: async () => { try { return (await fs.readdir(dir)).filter(okId); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } },
  };
};

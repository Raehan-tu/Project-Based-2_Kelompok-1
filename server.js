console.log('KELOMPOK 1');
console.log('Faiq Muhammad_F5512510001');
console.log('Raehan Hamdani_F5512510011');
console.log('Septiyanti Suci Ramandani_F55125100028');
console.log('Adraka Tristan Wistara_F5512520036');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
// [IMPORT GRAPHQL - DIISI OLEH SUCI]

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data', 'karyawan.json');
const CUTI_FILE = path.join(__dirname, 'data', 'cuti.json');
const KEY_FILE = path.join(__dirname, 'data', 'api-keys.json');
const USER_FILE = path.join(__dirname, 'data', 'users.json');
const TOKEN_SECRET = process.env.TOKEN_SECRET;
const MASA_TOKEN = 3600;
const V1_BERAKHIR = '2027-06-30T00:00:00Z';

if (!TOKEN_SECRET) {
    console.error('TOKEN_SECRET belum diatur. Jalankan: node --env-file=.env server.js');
    process.exit(1);
}

const batasPercobaanLogin = new Map();

// -----------------------------------------------------------------------------
// HELPER RESPONS
// -----------------------------------------------------------------------------
function kirimJSON(res, statusCode, data) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

function kirimError(res, statusCode, pesan) {
    kirimJSON(res, statusCode, { error: pesan });
}

// -----------------------------------------------------------------------------
// HELPER DATA & PERSISTENSI
// -----------------------------------------------------------------------------
async function bacaData() {
    const isi = await fs.readFile(DATA_FILE, 'utf8');
    return JSON.parse(isi);
}

async function simpanData(data) {
    await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

async function bacaCuti() {
    const isi = await fs.readFile(CUTI_FILE, 'utf8');
    return JSON.parse(isi);
}

async function simpanCuti(data) {
    await fs.writeFile(CUTI_FILE, JSON.stringify(data, null, 2));
}

// -----------------------------------------------------------------------------
// HELPER REQUEST & VALIDASI BODY
// -----------------------------------------------------------------------------
function buatError(statusCode, pesan) {
    const err = new Error(pesan);
    err.statusCode = statusCode;
    return err;
}

function bacaBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
        });
        req.on('end', () => {
            if (body === '') return resolve(null);
            try {
                resolve(JSON.parse(body));
            } catch (err) {
                reject(buatError(400, 'Body request bukan JSON yang valid'));
            }
        });
        req.on('error', reject);
    });
}

// ---------- keamanan ----------
async function periksaApiKey(req) {
    const kunci = req.headers['x-api-key'];
    if (!kunci) {
        throw buatError(401, 'API key tidak disertakan. Kirim melalui header x-api-key');
    }
    const isi = await fs.readFile(KEY_FILE, 'utf8');
    const pemilik = JSON.parse(isi).find((k) => k.key === kunci);
    if (!pemilik) {
        throw buatError(401, 'API key tidak dikenal');
    }
    return pemilik;
}

function samaAman(a, b) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function passwordCocok(password, user) {
    const hash = crypto.scryptSync(password, user.salt, 32).toString('hex');
    return samaAman(hash, user.passwordHash);
}

function keBase64Url(data) {
    return Buffer.from(JSON.stringify(data)).toString('base64url');
}

function tandaTangan(teks) {
    return crypto.createHmac('sha256', TOKEN_SECRET).update(teks).digest('base64url');
}

function buatToken(user) {
    const header = keBase64Url({ alg: 'HS256', typ: 'JWT' });
    const payload = keBase64Url({
        sub: String(user.id),
        username: user.username,
        role: user.role,
        karyawanId: user.karyawanId ?? null,
        exp: Math.floor(Date.now() / 1000) + MASA_TOKEN
    });
    const ttd = tandaTangan(`${header}.${payload}`);
    return `${header}.${payload}.${ttd}`;
}

function bacaToken(token) {
    const bagian = token.split('.');
    if (bagian.length !== 3) {
        throw buatError(401, 'Format token tidak valid');
    }
    const [header, payload, ttd] = bagian;
    if (!samaAman(ttd, tandaTangan(`${header}.${payload}`))) {
        throw buatError(401, 'Tanda tangan token tidak cocok');
    }
    const isi = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (isi.exp < Math.floor(Date.now() / 1000)) {
        throw buatError(401, 'Token sudah kedaluwarsa, silakan login kembali');
    }
    return isi;
}

function bacaPengguna(req) {
    const nilai = req.headers['authorization'];
    if (!nilai || !nilai.startsWith('Bearer ')) {
        return null;
    }
    return bacaToken(nilai.slice(7));
}

function wajibLogin(pengguna) {
    if (!pengguna) {
        throw buatError(401, 'Anda belum login. Kirim token melalui header Authorization');
    }
    return pengguna;
}

function wajibRole(pengguna, roleYangBoleh) {
    wajibLogin(pengguna);
    if (!roleYangBoleh.includes(pengguna.role)) {
        throw buatError(403, `Role ${pengguna.role} tidak berhak melakukan tindakan ini`);
    }
    return pengguna;
}

// [TEMPAT LOGIKA & PUBLIC API V2 - DIISI OLEH FAIQ]

// -----------------------------------------------------------------------------
// HANDLER ENDPOINT
// -----------------------------------------------------------------------------
function bentukKeluarV1(item) {
    return {
        id: item.id,
        nik: item.nik,
        nama: item.nama,
        pekerjaan: item.pekerjaan || item.jabatan,
        kode_kabupaten: item.kode_kabupaten || String(item.nik).slice(0, 4)
    };
}

async function daftarKaryawanV1(req, res, url) {
    let data = (await bacaData()).map(bentukKeluarV1);
    const nik = url.searchParams.get('nik');
    const nama = url.searchParams.get('nama');
    const pekerjaan = url.searchParams.get('pekerjaan');
    if (nik) data = data.filter((item) => item.nik.toLowerCase() === nik.toLowerCase());
    if (nama) data = data.filter((item) => item.nama.toLowerCase() === nama.toLowerCase());
    if (pekerjaan) data = data.filter((item) => item.pekerjaan.toLowerCase() === pekerjaan.toLowerCase());
    kirimJSON(res, 200, data);
}

async function detailKaryawanV1(req, res, id) {
    const data = await bacaData();
    const ditemukan = data.find((item) => item.id === id);
    if (!ditemukan) {
        return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }
    const karyawan = bentukKeluarV1(ditemukan);
    try {
        const apiUrl = `https://www.emsifa.com/api-wilayah-indonesia/api/regency/${karyawan.kode_kabupaten}.json`;
        const response = await fetch(apiUrl, { signal: AbortSignal.timeout(3000) });
        if (response.ok) {
            const dataWilayah = await response.json();
            karyawan.lokasi_penempatan = dataWilayah.name;
        } else {
            karyawan.lokasi_penempatan = 'Data wilayah tidak ditemukan di Public API';
        }
    } catch (err) {
        karyawan.lokasi_penempatan = 'Gagal menghubungi Public API Wilayah';
    }
    kirimJSON(res, 200, karyawan);
}

function periksaKaryawanV1(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw buatError(400, 'Body harus berupa object JSON yang valid');
    }
    const wajib = ['nik', 'nama', 'pekerjaan'];
    for (const field of wajib) {
        if (input[field] === undefined || input[field] === null || String(input[field]).trim() === '') {
            throw buatError(400, `Field ${field} wajib diisi`);
        }
    }
    const nik = String(input.nik).trim();
    const kodeKab = input.kode_kabupaten ? String(input.kode_kabupaten).trim() : nik.slice(0, 4);
    if (!kodeKab) {
        throw buatError(400, 'Field kode_kabupaten wajib diisi');
    }
    return {
        nik: nik,
        nama: String(input.nama).trim(),
        pekerjaan: String(input.pekerjaan).trim(),
        kode_kabupaten: kodeKab
    };
}

async function tambahKaryawanV1(req, res) {
    const bersih = periksaKaryawanV1(await bacaBody(req));
    const data = await bacaData();
    const idBaru = data.length === 0 ? 1 : Math.max(...data.map((item) => item.id)) + 1;
    const karyawan = { id: idBaru, ...bersih };
    data.push(karyawan);
    await simpanData(data);
    res.setHeader('Location', `/v1/karyawan/${idBaru}`);
    kirimJSON(res, 201, bentukKeluarV1(karyawan));
}

async function ubahKaryawanV1(req, res, id) {
    const bersih = periksaKaryawanV1(await bacaBody(req));
    const data = await bacaData();
    const index = data.findIndex((item) => item.id === id);
    if (index === -1) {
        return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }
    data[index] = { id: id, ...bersih };
    await simpanData(data);
    kirimJSON(res, 200, bentukKeluarV1(data[index]));
}

async function hapusKaryawanV1(req, res, id) {
    const data = await bacaData();
    const index = data.findIndex((item) => item.id === id);
    if (index === -1) {
        return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }
    data.splice(index, 1);
    await simpanData(data);
    res.writeHead(204);
    res.end();
}

// [TEMPAT HANDLER ENDPOINT V2 - DIISI OLEH FAIQ]

async function tanganiLogin(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return kirimError(res, 405, 'Endpoint /login hanya menerima method POST');
    }
    const input = await bacaBody(req);
    const lengkap = input !== null
        && typeof input.username === 'string'
        && typeof input.password === 'string';
    if (!lengkap) {
        return kirimError(res, 400, 'Body harus memuat username dan password');
    }

    const sekarang = Date.now();
    const catatan = batasPercobaanLogin.get(input.username);
    if (catatan && catatan.lockedUntil && sekarang < catatan.lockedUntil) {
        const sisaDetik = Math.ceil((catatan.lockedUntil - sekarang) / 1000);
        res.setHeader('Retry-After', sisaDetik);
        return kirimError(res, 429, `Terlalu banyak percobaan login gagal. Coba lagi dalam ${sisaDetik} detik`);
    }
    if (catatan && catatan.lockedUntil && sekarang >= catatan.lockedUntil) {
        batasPercobaanLogin.delete(input.username);
    }

    const isi = await fs.readFile(USER_FILE, 'utf8').catch(() => '[]');
    const users = isi.trim() ? JSON.parse(isi) : [];
    const user = users.find((u) => u.username === input.username);
    if (!user || !passwordCocok(input.password, user)) {
        const dataLogin = batasPercobaanLogin.get(input.username) || { count: 0, lockedUntil: 0 };
        dataLogin.count += 1;
        if (dataLogin.count >= 3) {
            dataLogin.lockedUntil = sekarang + 60000;
        }
        batasPercobaanLogin.set(input.username, dataLogin);
        return kirimError(res, 401, 'Username atau password salah');
    }

    batasPercobaanLogin.delete(input.username);
    kirimJSON(res, 200, {
        token: buatToken(user),
        tokenType: 'Bearer',
        expiresIn: MASA_TOKEN
    });
}

async function tanganiMe(req, res) {
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }
    const pengguna = wajibLogin(bacaPengguna(req));
    const sisaWaktu = Math.max(0, pengguna.exp - Math.floor(Date.now() / 1000));
    kirimJSON(res, 200, {
        id: Number(pengguna.sub) || pengguna.sub,
        username: pengguna.username,
        role: pengguna.role,
        karyawanId: pengguna.karyawanId,
        sisaWaktu: sisaWaktu,
        expiresIn: sisaWaktu
    });
}

// [TEMPAT GRAPHQL - DIISI OLEH SUCI]

// -----------------------------------------------------------------------------
// ROUTER & KERANGKA SERVER
// -----------------------------------------------------------------------------
async function router(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const segmen = url.pathname.split('/').filter(Boolean);

    if (url.pathname === '/openapi.yaml') {
        if (req.method !== 'GET') {
            res.setHeader('Allow', 'GET');
            return kirimError(res, 405, 'Endpoint /openapi.yaml hanya menerima method GET');
        }
        const isi = await fs.readFile(path.join(__dirname, 'openapi.yaml'), 'utf8');
        res.writeHead(200, {
            'Content-Type': 'text/yaml',
            'Content-Length': Buffer.byteLength(isi)
        });
        return res.end(isi);
    }

    const aplikasi = await periksaApiKey(req);
    console.log(` aplikasi: ${aplikasi.client}`);

    if (segmen[0] === 'login' && segmen.length === 1) {
        return tanganiLogin(req, res);
    }

    if (segmen[0] === 'me' && segmen.length === 1) {
        return tanganiMe(req, res);
    }

    // [TEMPAT ROUTE GRAPHQL - DIISI OLEH SUCI]

    let versi;
    let alamat;
    if (segmen[0] === 'v1' || segmen[0] === 'v2') {
        versi = segmen[0];
        alamat = segmen.slice(1);
    } else {
        const headerVersi = String(req.headers['x-api-version'] || '').trim().toLowerCase();
        if (headerVersi === '1' || headerVersi === 'v1') {
            versi = 'v1';
            alamat = segmen;
        } else if (headerVersi === '2' || headerVersi === 'v2') {
            versi = 'v2';
            alamat = segmen;
        } else {
            return kirimError(
                res,
                400,
                'Versi API tidak ditemukan atau tidak valid. Gunakan awalan URL (/v1/... atau /v2/...) atau header x-api-version bernilai 1 atau 2.'
            );
        }
    }

    if (versi === 'v1') {
        res.setHeader('Sunset', new Date(V1_BERAKHIR).toUTCString());
        res.setHeader('Deprecation', 'true');
        const pengguna = wajibLogin(bacaPengguna(req));

        if (alamat[0] !== 'karyawan' || alamat.length > 2) {
            return kirimError(res, 404, 'Endpoint v1 tidak ditemukan');
        }
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarKaryawanV1(req, res, url);
            if (req.method === 'POST') {
                wajibRole(pengguna, ['admin', 'pegawai']);
                return tambahKaryawanV1(req, res);
            }
            res.setHeader('Allow', 'GET, POST');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
        }
        const id = Number(alamat[1]);
        if (!Number.isInteger(id) || id < 1) {
            return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
        }
        if (req.method === 'GET') return detailKaryawanV1(req, res, id);
        if (req.method === 'PUT') {
            wajibRole(pengguna, ['admin', 'pegawai']);
            return ubahKaryawanV1(req, res, id);
        }
        if (req.method === 'DELETE') {
            wajibRole(pengguna, ['admin']);
            return hapusKaryawanV1(req, res, id);
        }
        res.setHeader('Allow', 'GET, PUT, DELETE');
        return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

    // [TEMPAT ROUTE V2 - DIISI OLEH FAIQ]

    return kirimError(res, 404, 'Endpoint tidak ditemukan');
}

const server = http.createServer(async (req, res) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
    try {
        await router(req, res);
    } catch (err) {
        if (err.statusCode) {
            return kirimError(res, err.statusCode, err.message);
        }
        console.error(err);
        kirimError(res, 500, 'Terjadi kesalahan pada server');
    }
});

server.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
});

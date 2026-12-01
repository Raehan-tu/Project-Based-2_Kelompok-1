console.log('KELOMPOK 1');
console.log('Faiq Muhammad_F5512510001');
console.log('Raehan Hamdani_F5512510011');
console.log('Septiyanti Suci Ramandani_F55125100028');
console.log('Adraka Tristan Wistara_F5512520036');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { buildSchema, graphql } = require('graphql');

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

// ---------- integrasi public API & logika karyawan/cuti ----------
const emsifaCache = new Map();
const liburCache = new Map();

async function ambilWilayahEmsifa(kodeKabupaten) {
    const kode = String(kodeKabupaten).trim();
    if (emsifaCache.has(kode)) {
        return emsifaCache.get(kode);
    }
    try {
        const apiUrl = `https://www.emsifa.com/api-wilayah-indonesia/api/regency/${kode}.json`;
        const response = await fetch(apiUrl, { signal: AbortSignal.timeout(3000) });
        if (response.ok) {
            const dataWilayah = await response.json();
            const hasil = { nama_wilayah: dataWilayah.name || 'Tidak diketahui', status_api: 'ok' };
            emsifaCache.set(kode, hasil);
            return hasil;
        }
        return { nama_wilayah: 'Data wilayah tidak ditemukan di Public API', status_api: 'not_found' };
    } catch (err) {
        return { nama_wilayah: 'Gagal menghubungi Public API Wilayah (fallback aktif)', status_api: 'fallback' };
    }
}

async function ambilLiburNasionalTahun(tahun) {
    if (liburCache.has(tahun)) {
        return { ok: true, items: liburCache.get(tahun) };
    }
    try {
        const apiUrl = `https://api-harilibur.vercel.app/api?year=${tahun}`;
        const response = await fetch(apiUrl, { signal: AbortSignal.timeout(3000) });
        if (!response.ok) return { ok: false, items: [] };
        const raw = await response.json();
        const list = Array.isArray(raw) ? raw : (Array.isArray(raw.data) ? raw.data : []);
        const nasional = list
            .filter((item) => item.is_national_holiday !== false)
            .map((item) => ({
                tanggal: item.holiday_date || item.date,
                keterangan: item.holiday_name || item.description || 'Hari Libur Nasional'
            }))
            .filter((item) => Boolean(item.tanggal));
        liburCache.set(tahun, nasional);
        return { ok: true, items: nasional };
    } catch (err) {
        return { ok: false, items: [] };
    }
}

function parseTanggalUTC(str) {
    if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) {
        throw buatError(400, `Format tanggal '${str}' harus YYYY-MM-DD`);
    }
    const [y, m, d] = str.trim().split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (Number.isNaN(date.getTime()) || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
        throw buatError(400, `Tanggal '${str}' tidak valid di kalender`);
    }
    return date;
}

async function hitungHariKerjaCuti(tanggalMulai, tanggalSelesai) {
    const start = parseTanggalUTC(tanggalMulai);
    const end = parseTanggalUTC(tanggalSelesai);
    if (end < start) {
        throw buatError(400, 'tanggal_selesai tidak boleh lebih awal dari tanggal_mulai');
    }

    const years = new Set();
    for (let y = start.getUTCFullYear(); y <= end.getUTCFullYear(); y++) {
        years.add(y);
    }

    const holidayMap = new Map();
    let semuaApiSukses = true;
    for (const year of years) {
        const res = await ambilLiburNasionalTahun(year);
        if (!res.ok) {
            semuaApiSukses = false;
        } else {
            for (const h of res.items) holidayMap.set(h.tanggal, h.keterangan);
        }
    }

    let jumlahHariTerpakai = 0;
    const liburNasionalTerlewati = [];
    const cursor = new Date(start.getTime());
    while (cursor <= end) {
        const day = cursor.getUTCDay();
        const iso = cursor.toISOString().slice(0, 10);
        if (day !== 0 && day !== 6) {
            if (holidayMap.has(iso)) {
                liburNasionalTerlewati.push({ tanggal: iso, keterangan: holidayMap.get(iso) });
            } else {
                jumlahHariTerpakai++;
            }
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return {
        jumlah_hari_terpakai: jumlahHariTerpakai,
        libur_nasional_terlewati: liburNasionalTerlewati,
        status_api_libur: semuaApiSukses ? 'ok' : 'fallback',
        catatan_api_libur: semuaApiSukses
            ? 'Perhitungan berhasil menggunakan API Hari Libur Nasional'
            : 'Public API Hari Libur tidak dapat dihubungi/lambat; hanya mengecualikan akhir pekan'
    };
}

function periksaKaryawan(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw buatError(400, 'Data karyawan harus berupa object');
    }
    const kurang = ['nik', 'nama', 'jabatan'].filter(
        (f) => typeof input[f] !== 'string' || input[f].trim() === ''
    );
    if (kurang.length > 0) {
        throw buatError(400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }
    const nik = input.nik.trim();
    if (!/^\d{16}$/.test(nik)) {
        throw buatError(400, 'NIK harus terdiri dari 16 digit angka');
    }
    const kodeKab = input.kode_kabupaten ? String(input.kode_kabupaten).trim() : nik.slice(0, 4);
    if (!/^\d{4}$/.test(kodeKab)) {
        throw buatError(400, 'Kode kabupaten (4 digit awal NIK) harus 4 digit angka');
    }
    return {
        nik: nik,
        nama: input.nama.trim(),
        jabatan: input.jabatan.trim(),
        unit_kerja: input.unit_kerja ? String(input.unit_kerja).trim() : 'Fakultas Teknik Untad',
        kode_kabupaten: kodeKab
    };
}

async function buatKaryawan(input) {
    const bersih = periksaKaryawan(input);
    const data = await bacaData();
    if (data.some((k) => k.nik === bersih.nik)) {
        throw buatError(400, `NIK ${bersih.nik} sudah terdaftar`);
    }
    const idBaru = data.length === 0 ? 1 : Math.max(...data.map((k) => k.id)) + 1;
    const item = { id: idBaru, ...bersih, jatah_cuti_tahunan: 12, sisa_cuti: 12 };
    data.push(item);
    await simpanData(data);
    return item;
}

async function ubahKaryawanLogika(id, input) {
    const bersih = periksaKaryawan(input);
    const data = await bacaData();
    const index = data.findIndex((k) => k.id === id);
    if (index === -1) {
        throw buatError(404, `Karyawan dengan id ${id} tidak ditemukan`);
    }
    if (data.some((k) => k.nik === bersih.nik && k.id !== id)) {
        throw buatError(400, `NIK ${bersih.nik} sudah dipakai karyawan lain`);
    }
    const lama = data[index];
    data[index] = {
        id: id,
        ...bersih,
        jatah_cuti_tahunan: lama.jatah_cuti_tahunan ?? 12,
        sisa_cuti: lama.sisa_cuti ?? 12
    };
    await simpanData(data);
    return data[index];
}

async function hapusKaryawanLogika(id) {
    const data = await bacaData();
    const index = data.findIndex((k) => k.id === id);
    if (index === -1) {
        throw buatError(404, `Karyawan dengan id ${id} tidak ditemukan`);
    }
    data.splice(index, 1);
    await simpanData(data);
    return true;
}

async function buatCuti(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw buatError(400, 'Data cuti harus berupa object');
    }
    const karyawanId = Number(input.karyawan_id);
    if (!Number.isInteger(karyawanId) || karyawanId < 1) {
        throw buatError(400, 'karyawan_id wajib berupa bilangan bulat positif');
    }
    if (typeof input.alasan !== 'string' || input.alasan.trim() === '') {
        throw buatError(400, 'Field alasan wajib diisi');
    }
    const dataKaryawan = await bacaData();
    const karyawan = dataKaryawan.find((k) => k.id === karyawanId);
    if (!karyawan) {
        throw buatError(404, `Karyawan dengan id ${karyawanId} tidak ditemukan`);
    }

    const tglMulai = String(input.tanggal_mulai || '').trim();
    const tglSelesai = String(input.tanggal_selesai || '').trim();
    const kalkulasi = await hitungHariKerjaCuti(tglMulai, tglSelesai);
    if (kalkulasi.jumlah_hari_terpakai <= 0) {
        throw buatError(400, 'Rentang tanggal tidak memiliki hari kerja efektif');
    }
    const sisaCuti = karyawan.sisa_cuti ?? 12;
    if (sisaCuti < kalkulasi.jumlah_hari_terpakai) {
        throw buatError(400, `Sisa cuti tidak mencukupi (sisa ${sisaCuti} hari, butuh ${kalkulasi.jumlah_hari_terpakai} hari)`);
    }

    const cutiList = await bacaCuti();
    const idBaru = cutiList.length === 0 ? 1 : Math.max(...cutiList.map((c) => c.id)) + 1;
    const item = {
        id: idBaru,
        karyawan_id: karyawanId,
        tanggal_mulai: tglMulai,
        tanggal_selesai: tglSelesai,
        jumlah_hari_terpakai: kalkulasi.jumlah_hari_terpakai,
        libur_nasional_terlewati: kalkulasi.libur_nasional_terlewati,
        alasan: input.alasan.trim(),
        status: 'menunggu',
        status_api_libur: kalkulasi.status_api_libur,
        catatan_api_libur: kalkulasi.catatan_api_libur
    };
    cutiList.push(item);
    await simpanCuti(cutiList);
    return item;
}

async function ubahStatusCutiLogika(id, statusInput) {
    const statusBaru = typeof statusInput === 'string' ? statusInput.trim().toLowerCase() : '';
    if (!['menunggu', 'disetujui', 'ditolak'].includes(statusBaru)) {
        throw buatError(400, 'Status cuti harus: menunggu, disetujui, atau ditolak');
    }
    const cutiList = await bacaCuti();
    const index = cutiList.findIndex((c) => c.id === id);
    if (index === -1) {
        throw buatError(404, `Data cuti dengan id ${id} tidak ditemukan`);
    }

    const cuti = cutiList[index];
    const statusLama = cuti.status;
    if (statusLama !== statusBaru) {
        const dataKaryawan = await bacaData();
        const kIndex = dataKaryawan.findIndex((k) => k.id === cuti.karyawan_id);
        if (kIndex === -1) throw buatError(404, 'Karyawan pemilik cuti tidak ditemukan');
        const sisa = dataKaryawan[kIndex].sisa_cuti ?? 12;

        if (statusBaru === 'disetujui' && statusLama !== 'disetujui') {
            if (sisa < cuti.jumlah_hari_terpakai) {
                throw buatError(400, `Sisa cuti tidak mencukupi (${sisa} hari)`);
            }
            dataKaryawan[kIndex].sisa_cuti = sisa - cuti.jumlah_hari_terpakai;
            await simpanData(dataKaryawan);
        } else if (statusLama === 'disetujui' && statusBaru !== 'disetujui') {
            dataKaryawan[kIndex].sisa_cuti = sisa + cuti.jumlah_hari_terpakai;
            await simpanData(dataKaryawan);
        }
        cuti.status = statusBaru;
        await simpanCuti(cutiList);
    }
    return cuti;
}

async function hapusCutiLogika(id) {
    const cutiList = await bacaCuti();
    const index = cutiList.findIndex((c) => c.id === id);
    if (index === -1) {
        throw buatError(404, `Data cuti dengan id ${id} tidak ditemukan`);
    }
    const terhapus = cutiList.splice(index, 1)[0];
    if (terhapus.status === 'disetujui') {
        const dataKaryawan = await bacaData();
        const kIndex = dataKaryawan.findIndex((k) => k.id === terhapus.karyawan_id);
        if (kIndex !== -1) {
            dataKaryawan[kIndex].sisa_cuti = (dataKaryawan[kIndex].sisa_cuti ?? 12) + terhapus.jumlah_hari_terpakai;
            await simpanData(dataKaryawan);
        }
    }
    await simpanCuti(cutiList);
    return true;
}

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

async function bentukKeluarV2(item) {
    const kodeKab = item.kode_kabupaten || String(item.nik).slice(0, 4);
    const wilayah = await ambilWilayahEmsifa(kodeKab);
    return {
        id: item.id,
        nik: item.nik,
        nama: item.nama,
        jabatan: item.jabatan || item.pekerjaan,
        unit_kerja: item.unit_kerja || 'Fakultas Teknik Untad',
        domisili: {
            kode_kabupaten: kodeKab,
            lokasi_penempatan: wilayah.nama_wilayah,
            status_api_wilayah: wilayah.status_api
        },
        jatah_cuti_tahunan: item.jatah_cuti_tahunan ?? 12,
        sisa_cuti: item.sisa_cuti ?? 12
    };
}

async function daftarKaryawanV2(req, res, url) {
    let data = await bacaData();
    const nik = url.searchParams.get('nik');
    const nama = url.searchParams.get('nama');
    const jabatan = url.searchParams.get('jabatan');
    if (nik) data = data.filter((item) => item.nik.toLowerCase() === nik.toLowerCase());
    if (nama) data = data.filter((item) => item.nama.toLowerCase().includes(nama.toLowerCase()));
    if (jabatan) {
        data = data.filter((item) => (item.jabatan || item.pekerjaan || '').toLowerCase() === jabatan.toLowerCase());
    }
    const hasil = await Promise.all(data.map(bentukKeluarV2));
    kirimJSON(res, 200, hasil);
}

async function detailKaryawanV2(req, res, id) {
    const data = await bacaData();
    const item = data.find((d) => d.id === id);
    if (!item) {
        return kirimError(res, 404, `Karyawan dengan id ${id} tidak ditemukan`);
    }
    kirimJSON(res, 200, await bentukKeluarV2(item));
}

async function tambahKaryawanV2(req, res) {
    const input = await bacaBody(req);
    const item = await buatKaryawan(input);
    res.setHeader('Location', `/v2/karyawan/${item.id}`);
    kirimJSON(res, 201, await bentukKeluarV2(item));
}

async function ubahKaryawanV2(req, res, id) {
    const input = await bacaBody(req);
    const item = await ubahKaryawanLogika(id, input);
    kirimJSON(res, 200, await bentukKeluarV2(item));
}

async function hapusKaryawanV2(req, res, id) {
    await hapusKaryawanLogika(id);
    res.writeHead(204);
    res.end();
}

async function daftarCuti(req, res, url) {
    let data = await bacaCuti();
    const karyawanIdParam = url.searchParams.get('karyawan_id');
    const status = url.searchParams.get('status');
    if (karyawanIdParam !== null && karyawanIdParam !== '') {
        const kid = Number(karyawanIdParam);
        if (!Number.isInteger(kid) || kid < 1) {
            return kirimError(res, 400, 'Filter karyawan_id harus berupa bilangan bulat positif');
        }
        data = data.filter((c) => c.karyawan_id === kid);
    }
    if (status) {
        data = data.filter((c) => c.status.toLowerCase() === status.toLowerCase());
    }
    kirimJSON(res, 200, data);
}

async function detailCuti(req, res, id) {
    const data = await bacaCuti();
    const item = data.find((c) => c.id === id);
    if (!item) {
        return kirimError(res, 404, `Data cuti dengan id ${id} tidak ditemukan`);
    }
    kirimJSON(res, 200, item);
}

async function tambahCuti(req, res) {
    const input = await bacaBody(req);
    const item = await buatCuti(input);
    res.setHeader('Location', `/v2/cuti/${item.id}`);
    kirimJSON(res, 201, item);
}

async function ubahCuti(req, res, id) {
    const input = await bacaBody(req);
    const item = await ubahStatusCutiLogika(id, input?.status);
    kirimJSON(res, 200, item);
}

async function hapusCuti(req, res, id) {
    await hapusCutiLogika(id);
    res.writeHead(204);
    res.end();
}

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

// ---------- graphql: schema ----------
const schema = buildSchema(`
    type Domisili {
        kode_kabupaten: String!
        lokasi_penempatan: String!
        status_api_wilayah: String
    }
    type LiburTerlewati {
        tanggal: String!
        keterangan: String!
    }
    type Cuti {
        id: ID!
        karyawan_id: Int!
        tanggal_mulai: String!
        tanggal_selesai: String!
        jumlah_hari_terpakai: Int!
        libur_nasional_terlewati: [LiburTerlewati]
        alasan: String!
        status: String!
        status_api_libur: String
        catatan_api_libur: String
        karyawan: Karyawan
    }
    type Karyawan {
        id: ID!
        nik: String!
        nama: String!
        jabatan: String!
        unit_kerja: String!
        domisili: Domisili!
        jatah_cuti_tahunan: Int!
        sisa_cuti: Int!
        riwayat_cuti: [Cuti]
    }
    type Query {
        daftarKaryawan(jabatan: String, nik: String): [Karyawan]
        karyawan(id: ID!): Karyawan
        daftarCuti(karyawan_id: Int, status: String): [Cuti]
        cuti(id: ID!): Cuti
    }
    type Mutation {
        ajukanCuti(
            karyawan_id: Int!
            tanggal_mulai: String!
            tanggal_selesai: String!
            alasan: String!
        ): Cuti
        tambahKaryawan(
            nik: String!
            nama: String!
            jabatan: String!
            unit_kerja: String
        ): Karyawan
        ubahStatusCuti(
            id: ID!
            status: String!
        ): Cuti
        hapusKaryawan(id: ID!): Boolean
    }
`);

function lengkapiKaryawanGql(item) {
    return {
        ...item,
        riwayat_cuti: async () => {
            const semuaCuti = await bacaCuti();
            return semuaCuti.filter((c) => c.karyawan_id === item.id).map(lengkapiCutiGql);
        }
    };
}

function lengkapiCutiGql(item) {
    return {
        ...item,
        karyawan: async () => {
            const data = await bacaData();
            const found = data.find((k) => k.id === item.karyawan_id);
            return found ? lengkapiKaryawanGql(await bentukKeluarV2(found)) : null;
        }
    };
}

// ---------- graphql: resolver ----------
const resolver = {
    daftarKaryawan: async (args, context) => {
        wajibLogin(context.pengguna);
        let data = await bacaData();
        if (args.jabatan) {
            data = data.filter((k) => (k.jabatan || k.pekerjaan || '').toLowerCase() === args.jabatan.toLowerCase());
        }
        if (args.nik) {
            data = data.filter((k) => k.nik === args.nik);
        }
        const keluar = await Promise.all(data.map(bentukKeluarV2));
        return keluar.map(lengkapiKaryawanGql);
    },
    karyawan: async (args, context) => {
        wajibLogin(context.pengguna);
        const data = await bacaData();
        const found = data.find((k) => k.id === Number(args.id));
        if (!found) throw buatError(404, `Karyawan dengan id ${args.id} tidak ditemukan`);
        return lengkapiKaryawanGql(await bentukKeluarV2(found));
    },
    daftarCuti: async (args, context) => {
        wajibLogin(context.pengguna);
        let list = await bacaCuti();
        if (args.karyawan_id !== undefined) list = list.filter((c) => c.karyawan_id === args.karyawan_id);
        if (args.status) list = list.filter((c) => c.status.toLowerCase() === args.status.toLowerCase());
        return list.map(lengkapiCutiGql);
    },
    cuti: async (args, context) => {
        wajibLogin(context.pengguna);
        const list = await bacaCuti();
        const found = list.find((c) => c.id === Number(args.id));
        if (!found) throw buatError(404, `Data cuti dengan id ${args.id} tidak ditemukan`);
        return lengkapiCutiGql(found);
    },
    ajukanCuti: async (args, context) => {
        wajibRole(context.pengguna, ['admin', 'pegawai']);
        const item = await buatCuti(args);
        return lengkapiCutiGql(item);
    },
    tambahKaryawan: async (args, context) => {
        wajibRole(context.pengguna, ['admin', 'pegawai']);
        const item = await buatKaryawan(args);
        return lengkapiKaryawanGql(await bentukKeluarV2(item));
    },
    ubahStatusCuti: async (args, context) => {
        wajibRole(context.pengguna, ['admin', 'pegawai']);
        const item = await ubahStatusCutiLogika(Number(args.id), args.status);
        return lengkapiCutiGql(item);
    },
    hapusKaryawan: async (args, context) => {
        wajibRole(context.pengguna, ['admin']);
        return hapusKaryawanLogika(Number(args.id));
    }
};

// ---------- graphql: handler ----------
async function tanganiGraphQL(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return kirimError(res, 405, 'Endpoint /graphql hanya menerima method POST');
    }
    const pengguna = wajibLogin(bacaPengguna(req));
    const body = await bacaBody(req);
    if (body === null || typeof body.query !== 'string') {
        return kirimError(res, 400, 'Body harus berupa JSON yang memiliki field query');
    }

    const hasil = await graphql({
        schema: schema,
        source: body.query,
        rootValue: resolver,
        contextValue: { pengguna: pengguna },
        variableValues: body.variables
    });

    if (hasil.errors && hasil.errors.length > 0 && hasil.errors[0].originalError?.statusCode) {
        return kirimJSON(res, hasil.errors[0].originalError.statusCode, hasil);
    }
    kirimJSON(res, 200, hasil);
}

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

    if (segmen[0] === 'graphql' && segmen.length === 1) {
        return tanganiGraphQL(req, res);
    }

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

    wajibLogin(bacaPengguna(req));

    if (alamat[0] === 'karyawan' && alamat.length <= 2) {
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarKaryawanV2(req, res, url);
            if (req.method === 'POST') {
                wajibRole(bacaPengguna(req), ['admin', 'pegawai']);
                return tambahKaryawanV2(req, res);
            }
            res.setHeader('Allow', 'GET, POST');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
        }

        const id = Number(alamat[1]);
        if (!Number.isInteger(id) || id < 1) {
            return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
        }
        if (req.method === 'GET') return detailKaryawanV2(req, res, id);
        if (req.method === 'PUT') {
            wajibRole(bacaPengguna(req), ['admin', 'pegawai']);
            return ubahKaryawanV2(req, res, id);
        }
        if (req.method === 'DELETE') {
            wajibRole(bacaPengguna(req), ['admin']);
            return hapusKaryawanV2(req, res, id);
        }
        res.setHeader('Allow', 'GET, PUT, DELETE');
        return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

    if (alamat[0] === 'cuti' && alamat.length <= 2) {
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarCuti(req, res, url);
            if (req.method === 'POST') {
                wajibRole(bacaPengguna(req), ['admin', 'pegawai']);
                return tambahCuti(req, res);
            }
            res.setHeader('Allow', 'GET, POST');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
        }

        const id = Number(alamat[1]);
        if (!Number.isInteger(id) || id < 1) {
            return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
        }
        if (req.method === 'GET') return detailCuti(req, res, id);
        if (req.method === 'PUT') {
            wajibRole(bacaPengguna(req), ['admin', 'pegawai']);
            return ubahCuti(req, res, id);
        }
        if (req.method === 'DELETE') {
            wajibRole(bacaPengguna(req), ['admin']);
            return hapusCuti(req, res, id);
        }
        res.setHeader('Allow', 'GET, PUT, DELETE');
        return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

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

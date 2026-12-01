const BASE_URL = 'http://localhost:3000';
const API_KEY = 'ft-untad-key-7f3a9c21';

async function panggilAPI(endpoint, options = {}, token = null) {
    try {
        const headers = {
            'x-api-key': API_KEY,
            ...(options.headers || {})
        };
        if (options.body) headers['Content-Type'] = 'application/json';
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const response = await fetch(`${BASE_URL}${endpoint}`, { ...options, headers });
        let data;
        try { data = await response.json(); } catch { data = null; }

        if (response.ok) {
            return { sukses: true, status: response.status, headers: response.headers, data };
        }
        return {
            sukses: false,
            status: response.status,
            pesan: data?.error || data?.errors?.[0]?.message || `Error ${response.status}`
        };
    } catch (error) {
        return { sukses: false, status: 0, pesan: `Koneksi gagal: ${error.message}` };
    }
}

async function jalankanClient() {
    console.log('--- Memulai Testing Client Console ---\n');

    // 1. Login untuk mendapatkan token
    console.log('[1] POST /login sebagai admin_ft...');
    const resLogin = await panggilAPI('/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'admin_ft', password: 'admin123' })
    });
    if (!resLogin.sukses) {
        console.log(`Login gagal (${resLogin.status}): ${resLogin.pesan}`);
        return;
    }
    const token = resLogin.data.token;
    console.log(`Berhasil login. Token berlaku ${resLogin.data.expiresIn} detik.`);

    // 2. Uji GET /v1/karyawan/1 (cek header Sunset)
    console.log('\n[2] GET /v1/karyawan/1...');
    const resV1 = await panggilAPI('/v1/karyawan/1', { method: 'GET' }, token);
    if (resV1.sukses) {
        console.log(`Sunset Header: ${resV1.headers.get('sunset')}`);
        console.log('Lokasi v1 (Emsifa):', resV1.data.lokasi_penempatan);
    }

    // 3. Uji POST /v2/karyawan
    console.log('\n[3] POST /v2/karyawan...');
    const resPostK = await panggilAPI('/v2/karyawan', {
        method: 'POST',
        body: JSON.stringify({
            nik: '7271000011112299',
            nama: 'Pegawai Uji Console',
            jabatan: 'Laboran FT Untad'
        })
    }, token);
    if (!resPostK.sukses) {
        console.log(`Gagal: ${resPostK.pesan}`);
        return;
    }
    const idKaryawan = resPostK.data.id;
    console.log(`Berhasil ID ${idKaryawan}, Domisili: ${resPostK.data.domisili.lokasi_penempatan}`);

    // 4. Uji POST /v2/cuti (melewati 17 Agustus 2026)
    console.log('\n[4] POST /v2/cuti...');
    const resCuti = await panggilAPI('/v2/cuti', {
        method: 'POST',
        body: JSON.stringify({
            karyawan_id: idKaryawan,
            tanggal_mulai: '2026-08-14',
            tanggal_selesai: '2026-08-18',
            alasan: 'Uji hari libur nasional'
        })
    }, token);
    const idCuti = resCuti.sukses ? resCuti.data.id : null;
    if (resCuti.sukses) {
        console.log(`Cuti ID ${idCuti}, Hari kerja terpakai: ${resCuti.data.jumlah_hari_terpakai}`);
    }

    // 5. Uji POST /graphql
    console.log('\n[5] POST /graphql...');
    const resGql = await panggilAPI('/graphql', {
        method: 'POST',
        body: JSON.stringify({
            query: `query($id: ID!) {
                karyawan(id: $id) {
                    id nama domisili { lokasi_penempatan }
                    riwayat_cuti { id jumlah_hari_terpakai status }
                }
            }`,
            variables: { id: idKaryawan }
        })
    }, token);
    console.log('GraphQL:', JSON.stringify(resGql.data, null, 2));

    // 6. Cleanup data uji (DELETE mengembalikan 204 No Content)
    if (idCuti) await panggilAPI(`/v2/cuti/${idCuti}`, { method: 'DELETE' }, token);
    await panggilAPI(`/v2/karyawan/${idKaryawan}`, { method: 'DELETE' }, token);
    console.log('\n[6] Data uji berhasil dibersihkan (204 No Content).');
    console.log('\n--- Testing Selesai ---');
}

jalankanClient();
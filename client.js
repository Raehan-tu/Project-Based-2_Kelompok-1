const BASE_URL = 'http://localhost:3000/karyawan';

async function panggilAPI(url, options = {}) {
    try {
        const response = await fetch(url, options);
        let data;
        try { data = await response.json(); } catch { data = null; }

        if (response.ok) {
            return { sukses: true, data: data };
        } else {
            return { sukses: false, pesan: data?.error || `Error ${response.status}` };
        }
    } catch (error) {
        return { sukses: false, pesan: `Koneksi gagal: ${error.message}` };
    }
}

async function jalankanClient() {
    console.log("--- Memulai Testing Client ---\n");
/*
    //GET ID 1
    console.log("[GET] Mengambil detail karyawan ID 1...");
    const resGet1 = await panggilAPI(`${BASE_URL}/1`);
    if (resGet1.sukses) {
        console.log(`Berhasil. Lokasi penempatan: ${resGet1.data.lokasi_penempatan}`);
        console.log(resGet1.data);
    } else {
        console.log(`Gagal: ${resGet1.pesan}`);
    }

    //GET ID 99
    console.log(`\n[GET] Mengambil detail karyawan ID 99...`);
    const resGet99 = await panggilAPI(`${BASE_URL}/99`);
    if (resGet99.sukses) {
        console.log(`Berhasil:`, resGet99.data);
    } else {
        console.log(`Skenario gagal ditangani dengan pesan: ${resGet99.pesan}`);
    }

    //POST
    console.log("\n[POST] Menambah data karyawan baru...");
    const dataBaru = {
        nik: "7271000011112222",
        nama: "Karyawan Uji",
        pekerjaan: "Intern",
        kode_kabupaten: "7271"
    };
    const resPost = await panggilAPI(BASE_URL, {
        method: 'POST',
        body: JSON.stringify(dataBaru)
    });

    if (resPost.sukses) {  
        console.log(`Berhasil menambah data. ID baru yang didapat: ${resPost.data.id}`);
    } else {
        console.log(`Gagal menambah data: ${resPost.pesan}`);
    }
*/
    //DELETE 
    const idHapus = 11; // Ubah angka ini sesuai ID yang ingin dihapus
    console.log(`\n[DELETE] Menghapus karyawan ID ${idHapus}...`);
    const resDel = await panggilAPI(`${BASE_URL}/${idHapus}`, {
        method: 'DELETE'
    });

    if (resDel.sukses) {
        console.log(`Berhasil menghapus data: ${resDel.data.nama}`);
    } else {
        console.log(`Gagal menghapus data: ${resDel.pesan}`);
    }
    

    console.log("\n--- Testing Selesai ---");

}
jalankanClient();
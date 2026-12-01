console.log('KELOMPOK 1');
console.log('Faiq Muhammad_F5512510001');
console.log('Raehan Hamdani_F5512510011');
console.log('Septiyanti Suci Ramandani_F55125100028');
console.log('Adraka Tristan Wistara_F5512520036');

const http = require('http');
const fs = require('fs/promises');
const path = require('path');

const PORT = 3000;
// Memastikan path mengarah ke Project1/data/karyawan.json
const DATA_FILE = path.join(__dirname, 'data', 'karyawan.json');

// Menambahkan 'kode_kabupaten' sebagai field yang wajib diisi
const FIELD_WAJIB = ['nik', 'nama', 'pekerjaan', 'kode_kabupaten']; // KODE DIKEMBANGKAN

function kirimJSON(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8'
  });
  res.end(JSON.stringify(data));
}

function kirimError(res, statusCode, pesan) {
  kirimJSON(res, statusCode, { error: pesan });
}

async function bacaData() {
  const isi = await fs.readFile(DATA_FILE, 'utf-8');
  return JSON.parse(isi);
}

async function simpanData(data) {
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

function buatError(statusCode, pesan) {
  const error = new Error(pesan);
  error.statusCode = statusCode;
  return error;
}

function bacaBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';

    req.on('data', chunk => {
      body += chunk;
    });

    req.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(buatError(400, 'Body harus berupa JSON yang valid'));
      }
    });

    req.on('error', reject);
  });
}

function cekFieldWajib(input) {
  for (const field of FIELD_WAJIB) {
    if (
      input[field] === undefined ||
      input[field] === null ||
      String(input[field]).trim() === ''
    ) {
      throw buatError(400, `Field ${field} wajib diisi`);
    }
  }
}

async function daftarKaryawan(req, res, url) {
  try {
    let data = await bacaData();

    const nik = url.searchParams.get('nik');
    const nama = url.searchParams.get('nama');
    const pekerjaan = url.searchParams.get('pekerjaan');

    if (nik) {
      data = data.filter(
        item => item.nik.toLowerCase() === nik.toLowerCase()
      );
    }

    if (nama) {
      data = data.filter(
        item => item.nama.toLowerCase() === nama.toLowerCase()
      );
    }

    if (pekerjaan) {
      data = data.filter(
        item => item.pekerjaan.toLowerCase() === pekerjaan.toLowerCase()
      );
    }

    kirimJSON(res, 200, data);
  } catch (error) {
    kirimError(res, error.statusCode || 500, error.message);
  }
}

// KODE DIKEMBANGKAN
async function detailKaryawan(req, res, id) {
  try {
    const data = await bacaData();
    const karyawan = data.find(item => item.id === id);

    if (!karyawan) {
      return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }

    //INTEGRASI PUBLIC API (EMSIFA)
    try {
      const apiUrl = `https://www.emsifa.com/api-wilayah-indonesia/api/regency/${karyawan.kode_kabupaten}.json`;
      const response = await fetch(apiUrl);
      
      if (response.ok) {
        const dataWilayah = await response.json();
        // Memasukkan nama wilayah ke dalam response JSON
        karyawan.lokasi_penempatan = dataWilayah.name; 
      } else {
        karyawan.lokasi_penempatan = "Data wilayah tidak ditemukan di Public API";
      }
    } catch (err) {
      // Penanganan jika server Emsifa down / tidak ada internet
      karyawan.lokasi_penempatan = "Gagal menghubungi Public API Wilayah"; 
    }


    kirimJSON(res, 200, karyawan);
  } catch (error) {
    kirimError(res, error.statusCode || 500, error.message);
  }
}

async function tambahKaryawan(req, res) {
  try {
    const input = await bacaBody(req);
    cekFieldWajib(input);

    const data = await bacaData();

    const idBaru =
      data.length > 0
        ? Math.max(...data.map(item => item.id)) + 1
        : 1;

    const karyawan = {
      id: idBaru,
      nik: input.nik.trim(),
      nama: input.nama.trim(),
      pekerjaan: input.pekerjaan.trim(),
      kode_kabupaten: input.kode_kabupaten.trim() 
    }; // Disimpan saat POST // KODE DIKEMBANGKAN

    data.push(karyawan);
    await simpanData(data);

    res.setHeader('Location', `/karyawan/${idBaru}`);
    kirimJSON(res, 201, karyawan);
  } catch (error) {
    kirimError(res, error.statusCode || 500, error.message);
  }
}

async function ubahKaryawan(req, res, id) {
  try {
    const input = await bacaBody(req);
    cekFieldWajib(input);

    const data = await bacaData();
    const index = data.findIndex(item => item.id === id);

    if (index === -1) {
      return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }

    data[index] = {
      id: id,
      nik: input.nik.trim(),
      nama: input.nama.trim(),
      pekerjaan: input.pekerjaan.trim(),
      kode_kabupaten: input.kode_kabupaten.trim() // Disimpan saat PUT
    };

    await simpanData(data);

    kirimJSON(res, 200, data[index]);
  } catch (error) {
    kirimError(res, error.statusCode || 500, error.message);
  }
}

async function hapusKaryawan(req, res, id) {
  try {
    const data = await bacaData();
    const index = data.findIndex(item => item.id === id);

    if (index === -1) {
      return kirimError(res, 404, 'Karyawan tidak ditemukan');
    }

    const karyawan = data.splice(index, 1)[0];

    await simpanData(data);

    kirimJSON(res, 200, karyawan);
  } catch (error) {
    kirimError(res, error.statusCode || 500, error.message);
  }
}

const server = http.createServer(async (req, res) => {
  // Tambahkan log sederhana agar terlihat di terminal saat ada request masuk
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`); 

  const url = new URL(req.url, `http://${req.headers.host}`);
  const segmen = url.pathname.split('/').filter(Boolean);

  if (segmen[0] !== 'karyawan' || segmen.length > 2) {
    return kirimError(res, 404, 'Endpoint tidak ditemukan');
  }

  if (segmen.length === 1) {
    if (req.method === 'GET') {
      return daftarKaryawan(req, res, url);
    }

    if (req.method === 'POST') {
      return tambahKaryawan(req, res);
    }

    return kirimError(res, 405, 'Method tidak diizinkan');
  }

  const id = Number(segmen[1]);

  if (Number.isNaN(id)) {
    return kirimError(res, 400, 'ID harus berupa angka');
  }

  if (req.method === 'GET') {
    return detailKaryawan(req, res, id);
  }

  if (req.method === 'PUT') {
    return ubahKaryawan(req, res, id);
  }

  if (req.method === 'DELETE') {
    return hapusKaryawan(req, res, id);
  }

  return kirimError(res, 405, 'Method tidak diizinkan');
});

server.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});


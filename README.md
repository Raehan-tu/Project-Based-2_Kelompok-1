# API Kepegawaian dan Cuti Fakultas Teknik Untad

Layanan **REST API (`/v1` & `/v2`)** dan **GraphQL (`/graphql`)** berbasis Node.js untuk manajemen data pegawai serta pengajuan cuti Fakultas Teknik Universitas Tadulako. Proyek ini merupakan pengembangan lanjutan dari Sub-CPMK 4 (Project Based 1) dengan fitur autentikasi API key, login bertoken HMAC-SHA256, kontrol akses berbasis role, *API versioning*, dokumentasi OpenAPI, pengujian otomatis Postman, serta integrasi dua Public API.

---

## Prasyarat

* **Node.js** versi **20.6.0 ke atas** (untuk dukungan `--watch` dan `--env-file`)
* **Git**
* **Postman** (opsional, untuk menjalankan Collection Runner)

---

## Cara Menjalankan Proyek dari Repository

1. **Clone repository**
   ```bash
   git clone https://github.com/Raehan-tu/Project-Based-2_Kelompok-1.git
   cd Project-Based-2_Kelompok-1
   ```

2. **Install dependensi**
   ```bash
   npm install
   ```

3. **Buat file konfigurasi rahasia lokal** *(lihat bagian **File yang Harus Dibuat Sendiri** di bawah)*

4. **Jalankan server**
   ```bash
   node --watch --env-file=.env server.js
   ```
   Server berjalan di `http://localhost:3000`.

5. **Jalankan client console** *(buka terminal baru saat server menyala)*
   ```bash
   node client.js
   ```

---

## File yang Harus Dibuat Sendiri (Tidak Ada di Repository)

Demi keamanan, file rahasia lokal dikecualikan melalui `.gitignore`. Sebelum menjalankan server, buat dua file berikut dari file contohnya:

1. **`.env`** *(salin dari `.env.example` di root folder)*
   ```bash
   cp .env.example .env
   ```
   Contoh isi `.env`:
   ```env
   TOKEN_SECRET=ft-untad-token-secret-kelompok-1-aman-2026
   ```

2. **`data/api-keys.json`** *(salin dari `data/api-keys.example.json`)*
   ```bash
   cp data/api-keys.example.json data/api-keys.json
   ```
   Contoh isi `data/api-keys.json`:
   ```json
   [
     {
       "client": "Aplikasi Kepegawaian FT Untad (Console & Postman)",
       "key": "ft-untad-key-7f3a9c21"
     },
     {
       "client": "Portal Akademik FT Untad",
       "key": "ft-untad-web-b84d1e06"
     }
   ]
   ```

---

## Akun Demo & Hak Akses (`POST /login`)

Seluruh request (kecuali `GET /openapi.yaml`) wajib menyertakan header `x-api-key` sesuai `data/api-keys.json`. Endpoint data dan mutasi mewajibkan header `Authorization: Bearer <token>`.

| Username | Password | Role | Hak Akses |
| :--- | :--- | :--- | :--- |
| `admin_ft` | `admin123` | `admin` | Akses penuh (`GET`, `POST`, `PUT`, `DELETE`) pada REST & GraphQL |
| `raehan` | `pegawai123` | `pegawai` | Diizinkan `GET`, `POST`, `PUT` — **dilarang `DELETE`** (`403 Forbidden`) |

*(Untuk menambah akun baru secara lokal, jalankan `node buat-user.js <username> <password> <admin|pegawai> [karyawanId]`.)*

---

## Integrasi 2 Public API

1. **Emsifa Wilayah Indonesia API** (`https://www.emsifa.com/api-wilayah-indonesia/`)
   Mengambil nama kabupaten/kota tempat tinggal pegawai berdasarkan **4 digit awal NIK** (`kode_kabupaten`) dengan timeout 3 detik dan *fallback* aman.
2. **API Hari Libur Nasional Indonesia** (`https://api-harilibur.vercel.app/api`)
   Menghitung jumlah hari kerja efektif pada pengajuan cuti (`POST /v2/cuti` dan mutation `ajukanCuti`) dengan membuang hari Sabtu, Minggu, dan tanggal merah nasional, disertai timeout 3 detik dan *fallback* perhitungan akhir pekan.

---

## Versi API & Daftar Endpoint Utama

API mendukung versioning melalui **URL prefix** (`/v1/...`, `/v2/...`) maupun **request header** (`x-api-version: 1` atau `x-api-version: 2`).

* **`POST /login`** — Autentikasi user (`scrypt` + token HMAC-SHA256)
* **`GET /me`** — Cek profil dan sisa masa berlaku token
* **`GET/POST/PUT/DELETE /v1/karyawan`** — Versi lama (*deprecated*, berakhir `2027-06-30T00:00:00Z`, mengirim header `Sunset` & `Deprecation`)
* **`GET/POST/PUT/DELETE /v2/karyawan`** — Versi baru (*breaking change*: `jabatan`, `unit_kerja`, objek `domisili`, `jatah_cuti_tahunan`, `sisa_cuti`)
* **`GET/POST/PUT/DELETE /v2/cuti`** — Pengajuan, persetujuan, dan pengelolaan cuti pegawai
* **`POST /graphql`** — Query relasi (`daftarKaryawan`, `karyawan`, `daftarCuti`, `cuti`) dan Mutation (`ajukanCuti`, `tambahKaryawan`, `ubahStatusCuti`, `hapusKaryawan`)
* **`GET /openapi.yaml`** — Spesifikasi OpenAPI 3.0.3 (dapat dibuka di Swagger Editor)

---

## Dokumentasi & Pengujian Otomatis

* **Swagger / OpenAPI:** Buka `openapi.yaml` di [Swagger Editor](https://editor.swagger.io) atau akses `http://localhost:3000/openapi.yaml`.
* **Postman / Newman:** Import file `postman/API_Kepegawaian_Cuti_FT_Untad.postman_collection.json` ke Postman lalu jalankan via **Collection Runner** (atau jalankan dari terminal dengan `npx newman run postman/API_Kepegawaian_Cuti_FT_Untad.postman_collection.json -n 2`).

---

## Anggota Kelompok 1

* **Faiq Muhammad** (`F5512510001`)
* **Raehan Hamdani** (`F5512510011`)
* **Septiyanti Suci Ramandani** (`F55125100028`)
* **Adraka Tristan Wistara** (`F5512520036`)

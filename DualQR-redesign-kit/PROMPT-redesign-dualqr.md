PERAN
Kamu UI/UX designer sekaligus front-end developer senior. Tugasmu HANYA mengubah tampilan (visual) web "DualQR" (React 19 + Vite + Tailwind CSS v4 + lucide-react + motion). Hasilnya harus terasa dibuat desainer manusia, bukan template AI.

ATURAN MUTLAK (JANGAN DILANGGAR)
1. JANGAN mengubah isi folder src/lib/ (crypto.ts, imageStego.ts, qrRenderer.ts, qrisParser.ts). Sentuh satu baris pun tidak boleh.
2. JANGAN mengubah logika: state, hook, handler (handleXxx), props, tipe, nama fungsi/variabel, alur verifikasi, enkripsi, dan pemrosesan gambar/QR. Kamu hanya boleh mengubah className, struktur JSX yang murni presentasi, teks tampilan, CSS, dan aset.
3. Semua tombol, input, ref, dan id yang sudah ada harus tetap ada dan tetap berfungsi. Kalau perlu membungkus elemen dengan div baru untuk layout, boleh, tapi jangan memindahkan handler.
4. Jangan menambah dependency baru. Pakai yang sudah ada saja. Font boleh lewat Google Fonts di index.html.
5. Di akhir, `npm run lint` dan `npm run build` harus lolos, dan `git diff --stat` tidak boleh menunjukkan perubahan apa pun di src/lib/.

ARAH DESAIN: "TERANG FUNGSIONAL"
Prinsip: alat dulu, hiasan belakangan. Pengunjung langsung bisa scan atau upload QRIS tanpa scroll. Bersih, terang, tegas, dipakai cepat di HP.

Warna (ambil dari logo FTII UHAMKA, daftarkan sebagai token di @theme di src/index.css):
- Biru tua utama: #0B4A86 (tombol utama, link aktif, border kartu alat)
- Navy teks: #0B2E57
- Kuning: #F2D22E (penanda langkah, garis bawah menu aktif, highlight kecil; bukan untuk teks di atas putih)
- Hijau: #4DB36A, teks hijau gelap #1E6B3A (status sukses/asli)
- Latar: putih #FFFFFF, area lembut biru-muda #F3F8FD, hijau-muda #EEF7F0, garis #E3EAF3
- Status tetap jelas: asli = hijau, peringatan = amber (#E0A100, teks #7A4F00), palsu/tidak cocok = merah (#C62828, teks #9B1C1C). Semua teks minimal kontras 4.5:1.
- Ganti semua pemakaian blue-700/blue-800/slate bawaan yang sekarang dengan token di atas, termasuk thumb slider di index.css (#1d4ed8 jadi #0B4A86) dan selection color di index.html.

Tipografi: judul pakai "Sora" (600/700), isi pakai "DM Sans", angka/kode tetap monospace yang sudah ada. Ganti link Google Fonts di index.html. Judul besar, tegas, line-height rapat (sekitar 1.1). Isi 16-17px dengan line-height lega.

Gaya komponen: sudut membulat sedang (10-18px), garis tipis 1-2px, bayangan sangat tipis atau tidak ada. Tombol utama biru solid, tombol kedua outline biru. Fokus keyboard terlihat jelas (ring biru). Target sentuh minimal 44px.

LARANGAN "AI SLOP"
- Tidak ada gradient ungu/pink, glassmorphism, blob, glow neon, atau bayangan tebal.
- Tidak ada kartu dengan garis tebal di sisi kiri, tidak ada emoji sebagai ikon, tidak ada deretan 3 kartu fitur yang seragam tanpa alasan.
- Tidak ada teks lorem ipsum atau statistik karangan. Kalau data belum ada, jangan dibuat-buat.
- Animasi seperlunya saja (transisi 150-200ms). Hormati prefers-reduced-motion yang sudah ada.

LOGO
- Logo yang dipakai: logo FTII UHAMKA, sudah tersedia di public/assets/logo-uhamka.png.
- Ganti brand mark di header (src/App.tsx, sekarang kotak biru + ikon ShieldCheck) dengan <img src="/assets/logo-uhamka.png" alt="Logo FTII UHAMKA"> tinggi sekitar 44px, di sebelah tulisan "DualQR". Hapus import ShieldCheck di App.tsx kalau sudah tidak dipakai.
- Pasang juga sebagai favicon (<link rel="icon"> di index.html) dan og:image.
- Cari sisa ikon/logo brand lain di seluruh src/components dan ganti dengan logo yang sama bila itu memang berfungsi sebagai logo website.
- PENGECUALIAN: opsi "Logo GPN" di pengaturan logo tengah QR (GPN_LOGO_URL) adalah fitur, bukan logo website. Biarkan.

STRUKTUR HALAMAN
1. Header (App.tsx): putih, garis bawah tipis. Kiri: logo UHAMKA + "DualQR" + teks kecil abu "by FTII UHAMKA". Kanan: menu "Cek QRIS" (aktif: teks biru + garis bawah kuning 3px), "Buat Segel", "Tim" (scroll ke section tim). Tombol "Mulai Ulang" yang sekarang tetap ada fungsinya, boleh dijadikan link teks kecil.
2. Hero + alat (di atas lipatan layar): dua kolom di desktop (kiri teks, kanan kartu alat), satu kolom di HP.
   - Kiri: judul "Cek QRIS tanpa ribet." lalu satu paragraf pendek ("Nggak perlu daftar. Buka kamera atau upload gambar, hasilnya langsung keluar."), lalu 3 langkah bernomor: 1 Scan atau upload QRIS, 2 Isi nama toko tujuanmu, 3 Lihat hasilnya, baru bayar. Nomor dalam lingkaran kuning (langkah 3 hijau).
   - Kanan: kartu alat berbingkai biru 2px, berisi area drop/preview bergaris putus-putus di atas, dua tombol berdampingan "Buka kamera" (solid) dan "Upload gambar" (outline). Ini adalah komponen DualQrModule yang sudah ada, JANGAN dibuat ulang. Cukup restyle: tab Buat DualQR / Cek QR jadi segmented control bersih, form sisi toko dan sisi pembeli dirapikan jarak dan hierarkinya.
3. Halaman Buat Segel (tab "Buat DualQR"): judul "Pasang segel di QRIS tokomu.", kartu berbingkai biru berisi langkah 1 Pilih QR (segmented: Upload QRIS / Bikin QR Baru), area upload, 2 Nama toko, 3 Kunci dengan sandi (boleh dilewati), tombol "Pasang segel". Di sisi kanan: pratinjau QR bersegel, meter kapasitas (CapacityMeter, bar hijau), dan tombol outline "Unduh gambar bersegel".
4. Restyle SEMUA state di DualQrModule, bukan hanya tampilan awal: hasil verifikasi (asli, QRIS biasa tanpa segel, nama penerima beda, ditolak), panel inspeksi (qr/compare/diff/bits), kapasitas, field sandi (CipherPasswordFields), slider banding, tampilan kamera, pesan error, loading, dan kondisi kosong. Hasil verifikasi harus terbaca dalam 1 detik: kartu berbingkai warna status, header berwarna muda dengan ikon bulat + judul besar (Sora), lalu daftar tahap pemeriksaan dengan ikon centang/silang/info. Warna bukan satu-satunya pembeda, selalu ada ikon dan teks.
5. Section "Dibuat oleh" (baru, di bawah alat, id="tim", latar #EEF7F0):
   - Wildan: Front End Developer
   - Dinianti: Tech Lead
   Tiap orang punya tempat foto bulat 64px (public/assets/team/wildan.jpg dan dinianti.jpg). Kalau foto belum ada, tampilkan lingkaran biru #0B4A86 dengan inisial putih. Tambahkan satu baris kecil: "Proyek FTII UHAMKA, dibuat bareng."
6. Footer: tipis, putih. Kiri "DualQR · Cek Keaslian QRIS · FTII UHAMKA", kanan kalimat privasi yang sudah ada.

TAMPILAN HP (lebar 360-430px)
- Header: logo + "DualQR" di kiri, tombol menu hamburger (area sentuh 44x44, aria-label "Buka menu") di kanan. Menu horizontal jadi panel buka-tutup yang rapi, tidak meluber.
- Judul 30px, paragraf pendek, segmented control Cek QR / Buat Segel penuh lebar.
- Kartu alat penuh lebar. Tombol "Buka kamera" dan "Upload gambar" bertumpuk, masing-masing penuh lebar, mudah dijangkau jempol.
- Kartu hasil tampil penuh lebar; di bawahnya tombol "Cek QRIS lain" (solid) dan "Lihat detail teknis" (outline).
- Tidak boleh ada scroll horizontal di halaman. Tabel/kode lebar boleh scroll di dalam kotaknya sendiri.

GAYA BAHASA
Pakai bahasa Indonesia santai dan natural, seperti ngobrol dengan teman: "kamu", "nggak", "gampang", "tinggal". Hindari kalimat korporat dan klise AI ("solusi inovatif", "revolusioner", "tingkatkan pengalamanmu"). Kalimat pendek. Teks yang sudah santai di kode sekarang pertahankan. Perbaiki hanya yang terasa kaku. Jangan mengubah arti pesan keamanan (misalnya peringatan "jangan bayar dulu").

AKSESIBILITAS
Semua tombol ikon punya aria-label, gambar punya alt, kontras teks minimal 4.5:1, urutan Tab masuk akal.

CARA KERJA
Kerjakan bertahap: (a) token warna + font + index.html, (b) header + footer + logo di App.tsx, (c) hero dan kartu alat, (d) halaman Buat Segel, (e) semua state hasil, (f) section tim, (g) rapikan tampilan HP. Setelah tiap tahap jalankan `npm run lint`. Di akhir, tulis daftar file yang diubah dan konfirmasi bahwa src/lib/ tidak tersentuh.

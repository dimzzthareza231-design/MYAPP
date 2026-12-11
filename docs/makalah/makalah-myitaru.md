---
lang: id-ID
---

# HALAMAN JUDUL

**MYITARU SIMK: Rancang Bangun Sistem Informasi Manajemen Klinik dan Rekam Medis Elektronik Terintegrasi Berbasis *Progressive Web App* dan *Edge Computing***

Proposal Makalah

Disusun oleh:\
**Dimas Pangestu Putra Alifia**\
[NIM — diisi penulis]

[Program Studi Rekam Medis dan Informasi Kesehatan / Informatika Kesehatan — diisi penulis]\
[Nama Perguruan Tinggi — diisi penulis]\
2026

---

# ABSTRAK

Kewajiban penyelenggaraan Rekam Medis Elektronik (RME) bagi seluruh fasilitas pelayanan kesehatan di Indonesia melalui Peraturan Menteri Kesehatan Nomor 24 Tahun 2022 menuntut tersedianya sistem informasi yang terjangkau, aman, dan mampu berinteroperasi dengan platform nasional SATUSEHAT serta sistem Jaminan Kesehatan Nasional (JKN). Makalah ini memaparkan rancang bangun **MYITARU SIMK**, sebuah platform sistem informasi manajemen klinik dan RME yang terdiri atas empat aplikasi dalam satu basis kode: Web Publik, Aplikasi Pasien, Aplikasi Inti (SIMK/RME), dan Portal Karyawan. Platform dibangun sebagai *Progressive Web App* (PWA) menggunakan React 19 dan TypeScript, dijalankan di jaringan *edge* Cloudflare Workers dengan basis data Cloudflare D1 yang dipisah per aplikasi, serta dilengkapi layanan pendamping FastAPI (Python) dan dukungan keputusan klinis berbasis model bahasa Google Gemini. Metode yang digunakan adalah *Design Science Research* dengan siklus pengembangan iteratif. Hasilnya berupa prototipe fungsional yang mencakup lebih dari 30 modul — pendaftaran, IGD dan triase, rawat jalan, rawat inap, ICU, laboratorium, radiologi, farmasi, kasir, klaim BPJS, bridging SATUSEHAT, audit trail, hingga manajemen SDM — dengan kontrol akses berbasis peran (RBAC). Makalah ini juga mendokumentasikan seluruh antarmuka melalui tangkapan layar beserta penjelasannya, serta mengidentifikasi keterbatasan yang perlu diselesaikan sebelum sistem digunakan pada lingkungan produksi.

**Kata kunci:** rekam medis elektronik, sistem informasi manajemen klinik, SATUSEHAT, *progressive web app*, *edge computing*, RBAC, dukungan keputusan klinis.

---

# BAB I PENDAHULUAN

## 1.1 Latar Belakang

Transformasi digital sektor kesehatan merupakan agenda global dan nasional. Organisasi Kesehatan Dunia (WHO) melalui *Global Strategy on Digital Health 2020–2025* mendorong negara anggota untuk mengadopsi teknologi digital yang terstandar, interoperabel, dan berpusat pada pasien (World Health Organization, 2021). Di Indonesia, Kementerian Kesehatan menetapkan *Cetak Biru Strategi Transformasi Digital Kesehatan 2024* yang menempatkan integrasi data, aplikasi layanan, dan ekosistem teknologi kesehatan sebagai pilar utama (Kementerian Kesehatan RI, 2021).

Secara regulatif, Peraturan Menteri Kesehatan (Permenkes) Nomor 24 Tahun 2022 tentang Rekam Medis mewajibkan seluruh fasilitas pelayanan kesehatan menyelenggarakan rekam medis secara elektronik dan terhubung dengan platform SATUSEHAT (Kementerian Kesehatan RI, 2022a). Ketentuan ini diperkuat Permenkes Nomor 18 Tahun 2022 tentang Penyelenggaraan Satu Data Bidang Kesehatan melalui Sistem Informasi Kesehatan (Kementerian Kesehatan RI, 2022b) dan Undang-Undang Nomor 17 Tahun 2023 tentang Kesehatan. Di sisi lain, Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) menggolongkan data kesehatan sebagai data pribadi yang bersifat spesifik sehingga pemrosesannya memerlukan perlindungan yang ketat (Republik Indonesia, 2022).

Literatur menunjukkan bahwa teknologi informasi kesehatan berdampak positif pada kualitas, efisiensi, dan keselamatan layanan (Chaudhry et al., 2006; Buntin et al., 2011). Namun, banyak klinik pratama dan klinik utama menghadapi kendala biaya lisensi, kebutuhan server lokal, serta kesulitan integrasi dengan BPJS Kesehatan dan SATUSEHAT. Sistem yang terpecah-pecah (pendaftaran, rekam medis, farmasi, dan kasir dalam aplikasi berbeda) juga menyebabkan duplikasi data dan menyulitkan audit. Interoperabilitas menjadi prasyarat bagi kedokteran digital (Lehne et al., 2019), dan standar HL7 FHIR kini menjadi acuan pertukaran data kesehatan, termasuk pada SATUSEHAT (HL7 International, 2019).

Perkembangan arsitektur *Progressive Web App* (PWA) memungkinkan satu aplikasi web berperilaku seperti aplikasi *native* yang dapat dipasang dan bekerja luring (Biørn-Hansen et al., 2017), sedangkan *edge computing* mendekatkan komputasi ke pengguna sehingga latensi menurun dan biaya infrastruktur dapat ditekan (Shi et al., 2016; Satyanarayanan, 2017). Berangkat dari kondisi tersebut, penulis merancang **MYITARU SIMK** sebagai platform terpadu yang menggabungkan layanan pasien, RME, dan manajemen kepegawaian dalam satu PWA yang berjalan di *edge*.

## 1.2 Rumusan Masalah

1. Bagaimana merancang arsitektur sistem informasi klinik yang memisahkan aplikasi publik, aplikasi klinis inti, dan portal karyawan namun tetap dikelola dalam satu basis kode?
2. Bagaimana mengimplementasikan modul RME dan layanan klinis yang selaras dengan Permenkes 24/2022 serta siap berintegrasi dengan SATUSEHAT dan BPJS Kesehatan?
3. Bagaimana menerapkan pengamanan akses dan jejak audit yang sesuai prinsip UU PDP?
4. Bagaimana memanfaatkan kecerdasan artifisial sebagai pendukung keputusan klinis secara bertanggung jawab?

## 1.3 Tujuan

1. Menghasilkan rancangan arsitektur empat aplikasi dalam satu platform PWA berbasis *edge*.
2. Mengimplementasikan prototipe modul pelayanan, penunjang, administrasi, dan integrasi.
3. Menerapkan RBAC, autentikasi staf terverifikasi server, MFA, dan *audit trail*.
4. Menyediakan fitur dukungan keputusan klinis dan audit klaim berbasis AI generatif.

## 1.4 Manfaat

- **Bagi fasilitas kesehatan:** alternatif SIMK terjangkau tanpa server lokal, mendukung pemenuhan kewajiban RME.
- **Bagi pasien:** pendaftaran daring, cek antrean, akses hasil pemeriksaan dan tagihan dari ponsel.
- **Bagi tenaga kesehatan dan karyawan:** alur kerja terpadu dan portal kepegawaian (absensi, cuti, gaji).
- **Bagi akademik:** studi kasus penerapan informatika kesehatan, interoperabilitas, dan rekayasa perangkat lunak modern.

## 1.5 Batasan Masalah

1. Sistem berstatus **prototipe akademik**; integrasi BPJS VClaim dan SATUSEHAT masih menggunakan lingkungan *sandbox*/simulasi.
2. Seluruh data pasien dalam makalah ini adalah **data contoh (dummy)**, bukan rekam medis nyata.
3. Evaluasi difokuskan pada fungsionalitas dan arsitektur; uji usabilitas dan uji penerimaan pengguna direncanakan pada tahap berikutnya.

---

# BAB II TINJAUAN PUSTAKA

## 2.1 Rekam Medis Elektronik

Rekam medis adalah dokumen berisi data identitas pasien, pemeriksaan, pengobatan, tindakan, dan pelayanan lain yang telah diberikan kepada pasien; RME adalah rekam medis yang dibuat menggunakan sistem elektronik (Kementerian Kesehatan RI, 2022a). Permenkes 24/2022 mengatur kegiatan penyelenggaraan RME mulai dari registrasi pasien, pendistribusian data, pengisian informasi klinis, pengolahan, penginputan untuk klaim pembiayaan, penyimpanan, penjaminan mutu, hingga transfer isi rekam medis. Variabel dan metadata minimum RME dibakukan melalui Keputusan Menteri Kesehatan HK.01.07/MENKES/1423/2022 (Kementerian Kesehatan RI, 2022c). Format dokumentasi klinis SOAP (*Subjective, Objective, Assessment, Plan*) yang digunakan pada modul RME berakar dari konsep *problem-oriented medical record* (Weed, 1968).

## 2.2 Sistem Informasi Manajemen Rumah Sakit/Klinik

Permenkes Nomor 82 Tahun 2013 mendefinisikan SIMRS sebagai sistem teknologi informasi komunikasi yang memproses dan mengintegrasikan seluruh alur proses pelayanan rumah sakit dalam bentuk jaringan koordinasi, pelaporan, dan prosedur administrasi (Kementerian Kesehatan RI, 2013). Konsep ini diadaptasi oleh MYITARU SIMK untuk skala klinik dengan opsi "Mode Rumah Sakit" yang membuka modul tambahan seperti rawat inap, ICU, dan kamar operasi. Kerangka informatika biomedis menekankan bahwa sistem klinis harus mendukung alur kerja, bukan sekadar menyimpan data (Shortliffe & Cimino, 2021).

## 2.3 Interoperabilitas, HL7 FHIR, dan SATUSEHAT

HL7 FHIR (*Fast Healthcare Interoperability Resources*) adalah standar pertukaran data kesehatan berbasis *resource* dan RESTful API (HL7 International, 2019). Pendekatan SMART on FHIR membuktikan bahwa aplikasi pihak ketiga dapat dibangun di atas API standar (Mandel et al., 2016). Platform SATUSEHAT milik Kementerian Kesehatan menggunakan FHIR R4 sebagai standar pertukaran data antarfasilitas (Kementerian Kesehatan RI, 2022b). Dalam konteks JKN yang diatur Peraturan Presiden Nomor 82 Tahun 2018, fasilitas kesehatan juga perlu terhubung dengan layanan BPJS Kesehatan seperti VClaim (penerbitan SEP dan rujukan) dan HFIS.

## 2.4 Progressive Web App dan Edge Computing

PWA adalah aplikasi web yang memanfaatkan *service worker* dan *web app manifest* sehingga dapat dipasang, bekerja luring, dan menerima notifikasi (Biørn-Hansen et al., 2017). *Edge computing* memindahkan pemrosesan ke titik jaringan yang dekat dengan pengguna untuk menurunkan latensi dan beban pusat data (Shi et al., 2016; Satyanarayanan, 2017). Cloudflare Workers dan D1 merupakan implementasi komersial paradigma *serverless edge* yang digunakan dalam penelitian ini.

## 2.5 Keamanan Informasi dan Kontrol Akses

*Role-Based Access Control* (RBAC) memberikan hak akses berdasarkan peran pengguna sehingga prinsip *least privilege* dapat ditegakkan (Sandhu et al., 1996). Pedoman identitas digital NIST SP 800-63B merekomendasikan penyimpanan kata sandi menggunakan fungsi derivasi kunci yang lambat (misalnya PBKDF2) dan autentikasi multifaktor untuk akses berisiko tinggi (Grassi et al., 2017). OWASP Top 10 menjadi acuan pencegahan kerentanan aplikasi web (OWASP Foundation, 2021). UU PDP mensyaratkan pengendali data menjaga kerahasiaan, integritas, serta mencatat aktivitas pemrosesan (Republik Indonesia, 2022).

## 2.6 Kecerdasan Artifisial dalam Dukungan Keputusan Klinis

Sistem pendukung keputusan klinis (*Clinical Decision Support System*, CDSS) terbukti dapat meningkatkan kepatuhan terhadap pedoman dan keselamatan pasien, namun juga membawa risiko seperti *alert fatigue* dan ketergantungan berlebih (Sutton et al., 2020). Konvergensi kecerdasan manusia dan mesin membuka peluang "kedokteran berkinerja tinggi", dengan catatan validasi dan pengawasan klinisi tetap diperlukan (Topol, 2019). Prinsip ini diterapkan pada MYITARU dengan menempatkan AI sebagai asisten, bukan penentu diagnosis akhir.

## 2.7 Model Keberhasilan Sistem Informasi

Model DeLone dan McLean menilai keberhasilan sistem informasi dari kualitas sistem, kualitas informasi, kualitas layanan, penggunaan, kepuasan pengguna, dan manfaat bersih (DeLone & McLean, 2003). Model ini, bersama standar kualitas perangkat lunak ISO/IEC 25010 (ISO/IEC, 2011) dan *Technology Acceptance Model* (Davis, 1989), menjadi rujukan rencana evaluasi sistem.

---

# BAB III METODOLOGI

## 3.1 Pendekatan Penelitian

Penelitian menggunakan *Design Science Research* (DSR), yaitu paradigma yang menghasilkan artefak teknologi untuk memecahkan masalah organisasi dan mengevaluasinya secara sistematis (Hevner et al., 2004). Tahapan yang dilakukan: (1) identifikasi masalah dan regulasi, (2) penentuan tujuan solusi, (3) perancangan dan pengembangan artefak, (4) demonstrasi, (5) evaluasi, dan (6) komunikasi hasil melalui makalah ini.

## 3.2 Model Pengembangan Perangkat Lunak

Pengembangan dilakukan secara iteratif-inkremental (Pressman & Maxim, 2020; Sommerville, 2016): setiap iterasi menambah atau menyempurnakan modul, diikuti pengujian otomatis melalui *continuous integration* (CI) di GitHub Actions. Perubahan dicatat dalam CHANGELOG dan *pull request* sehingga jejak pengembangan dapat ditelusuri.

## 3.3 Perangkat dan Teknologi

| Lapisan | Teknologi |
|---|---|
| Antarmuka | React 19, TypeScript 7, React Router 7, Tailwind CSS 4, Recharts |
| Build & PWA | Vite 6, *service worker*, *web app manifest* |
| Server aplikasi | Express 4 (pengembangan lokal) dan Cloudflare Workers (produksi) |
| Basis data | Cloudflare D1 (SQLite di *edge*), dipisah per aplikasi; Cloudflare KV untuk aset |
| Layanan pendamping | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL (Python) |
| Kecerdasan artifisial | Google Gemini melalui SDK `@google/genai` |
| Autentikasi | Akun staf (PBKDF2-SHA256, token sesi bertanda tangan), Firebase Auth/Google, MFA |
| Integrasi | BPJS VClaim, Vedika, HFIS, Kemenkes SATUSEHAT (FHIR), Orthanc PACS, WhatsApp Gateway |
| Pengujian | Vitest (TypeScript) dan Pytest (Python), CI GitHub Actions |

## 3.4 Teknik Dokumentasi Antarmuka

Tangkapan layar Web Publik diambil langsung dari situs produksi (`db-publik.myitaru.my.id`). Tangkapan layar Aplikasi Inti, Aplikasi Pasien, dan Portal Karyawan diambil dari server pengembangan lokal menggunakan akun demo dan **data contoh**, sehingga tidak ada data pasien nyata yang ditampilkan. Pengambilan dilakukan secara otomatis menggunakan Playwright (Chromium) pada resolusi 1440×900 piksel untuk desktop dan 412×860 piksel untuk ponsel.

---

# BAB IV HASIL DAN PEMBAHASAN

## 4.1 Arsitektur Sistem

MYITARU SIMK dibangun sebagai satu PWA yang melayani empat aplikasi melalui domain berbeda:

| Aplikasi | Domain | Pengguna | Fungsi utama |
|---|---|---|---|
| Web Publik | db-publik.myitaru.my.id | Masyarakat dan pasien | Profil layanan, jadwal dokter, pendaftaran daring, cek antrean |
| Aplikasi Pasien | db-publik.myitaru.my.id/mobile | Pasien terdaftar | Janji temu, hasil lab/radiologi, tagihan, profil |
| Aplikasi Inti (SIMK/RME) | db-inti.myitaru.my.id | Tenaga medis dan staf | Seluruh modul klinis, penunjang, keuangan, integrasi |
| Portal Karyawan | db-karyawan.myitaru.my.id | Karyawan 34 divisi | Absensi geofencing, shift, cuti, gaji, SBAR |

![Gambar 4.1 Gambaran arsitektur sistem MYITARU SIMK (visualisasi 3D)](../konsep-3d/gambaran-sistem-hd.jpg)

Satu Cloudflare Worker menangani *routing* per domain, penyajian aset statis dari KV, dan API. Setiap aplikasi memiliki basis data D1 terpisah sehingga kebocoran atau kegagalan pada satu aplikasi tidak memengaruhi aplikasi lain — penerapan prinsip *defense in depth*. Modul `access.ts` memastikan rute klinis tidak dapat diakses dari domain publik. Alur permintaan terdiri atas lima gerbang: normalisasi domain, pengalihan halaman awal, kontrol akses, API, dan penyajian aset.

![Gambar 4.2 Alur permintaan (request) melalui lima gerbang Worker](../konsep-3d/alur-request-hd.jpg)

## 4.2 Web Publik

Web Publik merupakan "pintu depan" fasilitas kesehatan bagi masyarakat. Halaman ini dioptimalkan untuk mesin pencari dan dapat dipasang sebagai aplikasi.

![Gambar 4.3 Beranda Web Publik: *hero banner* layanan unggulan, navigasi utama, dan kotak pencarian dokter/poliklinik](img/p01-beranda.jpg)

Beranda menampilkan informasi IGD 24 jam, jam besuk, kontak *customer relations*, serta tombol **Daftar Online** yang selalu terlihat. Kotak pencarian memungkinkan pasien mencari dokter atau poliklinik dari 24 unit yang tersedia.

![Gambar 4.4 Jadwal dokter, pendaftaran daring, dan status antrean](img/p02-jadwal-antrean.jpg)

Bagian ini menghubungkan jadwal praktik dokter dengan formulir registrasi kunjungan. Pasien memilih dokter, mengisi data, dan memperoleh nomor antrean. Formulir dilindungi Cloudflare Turnstile untuk mencegah pendaftaran otomatis (*bot*).

![Gambar 4.5 Unit pelayanan medis, penunjang, dan terapi 24 jam](img/p03-layanan-medis.jpg)

![Gambar 4.6 Pusat unggulan spesialis dan bedah minimal invasif](img/p04-pusat-unggulan.jpg)

![Gambar 4.7 Pilihan kelas kamar rawat inap dan jam besuk](img/p05-rawat-inap.jpg)

![Gambar 4.8 Layanan fisioterapi *home care* dan paket *medical check-up* dengan harga transparan](img/p06-homecare-mcu.jpg)

Gambar 4.5–4.8 menyajikan katalog layanan secara transparan, termasuk tarif paket MCU. Transparansi informasi layanan dan biaya mendukung hak pasien atas informasi sebagaimana diamanatkan UU Kesehatan.

![Gambar 4.9 Promosi Aplikasi Pasien: cek antrean, jadwal dokter, dan hasil lab dari ponsel](img/p07-promo-aplikasi-mobile.jpg)

![Gambar 4.10 Mitra asuransi, BPJS Kesehatan, dan perusahaan](img/p08-mitra-asuransi.jpg)

![Gambar 4.11 Edukasi medis terverifikasi dokter dan testimoni pasien](img/p09-edukasi-testimoni.jpg)

![Gambar 4.12 Lokasi, kontak, dan jam layanan](img/p10-lokasi-kontak.jpg)

## 4.3 Aplikasi Pasien (Mobile)

Aplikasi Pasien dapat diakses melalui `/mobile` dan dipasang ke layar utama ponsel sebagai PWA.

![Gambar 4.13 Halaman masuk Aplikasi Pasien: verifikasi No. RM dan tanggal lahir, akun Google, atau pendaftaran pasien baru](img/m01-mobile-login.jpg)

Pasien masuk menggunakan kombinasi Nomor Rekam Medis dan tanggal lahir (dua faktor identitas), akun Google, atau mendaftar sebagai pasien baru.

![Gambar 4.14 Beranda pasien: antrean aktif, peringatan alergi, dan tanda vital terakhir](img/m02-mobile-beranda.jpg)

Beranda menampilkan antrean aktif hari ini beserta estimasi waktu tunggu, **peringatan alergi** yang tercatat di RME, dan tanda vital terakhir. Label "Akun uji coba" menegaskan bahwa data yang ditampilkan adalah data contoh.

![Gambar 4.15 Riwayat janji temu serta pencarian jadwal dokter dan pengambilan antrean](img/m03-mobile-jadwal.jpg)

![Gambar 4.16 Hasil medis: resume dan diagnosis, hasil laboratorium/radiologi, dan resep obat](img/m04-mobile-hasil.jpg)

![Gambar 4.17 Rincian tagihan, penjaminan BPJS, pengiriman tagihan ke WhatsApp, serta profil dan kontak pasien](img/m05-mobile-tagihan.jpg)

Fitur ini mewujudkan hak pasien untuk memperoleh isi ringkasan rekam medis sebagaimana diatur Permenkes 24/2022, sekaligus mengurangi antrean di loket.

## 4.4 Aplikasi Inti (SIMK/RME)

### 4.4.1 Autentikasi dan Dasbor

![Gambar 4.18 Portal masuk Sistem Inti dengan akses berbasis peran (RBAC) dan pilihan mode fasilitas Klinik/Rumah Sakit](img/i01-login.jpg)

Staf memilih **mode fasilitas** (Modul Klinik atau Modul Rumah Sakit) lalu masuk dengan akun staf atau akun Google institusi. Kata sandi diverifikasi di server menggunakan hash PBKDF2-SHA256 — hash tidak pernah dikirim ke peramban — dan peran klinis/admin diwajibkan menggunakan MFA. Kartu peran (Admin, Dokter, Perawat, Perekam Medis, Apoteker, Laboratorium, Kasir) menunjukkan penerapan RBAC.

![Gambar 4.19 Dasbor utama: jam layanan, total pasien, indikator kesehatan nasional, antrean poli *real-time*, dan direktori modul](img/i02-dashboard.jpg)

![Gambar 4.20 *Command Center*: pemantauan operasional lintas cabang](img/i03-command-center.jpg)

### 4.4.2 Modul Pelayanan

![Gambar 4.21 Pendaftaran dan admisi pasien: master data pasien, registrasi kunjungan, dan statistik harian](img/i04-pendaftaran.jpg)

![Gambar 4.22 Layar *display* antrean poli untuk ruang tunggu](img/i05-display-antrian.jpg)

![Gambar 4.23 Rekam Medis Elektronik: daftar rekam medis, kelengkapan dokumen, dan kode diagnosis ICD-10](img/i06-rekam-medis.jpg)

Modul RME menampilkan indikator kelengkapan rekam medis — salah satu indikator mutu unit rekam medis — serta pengodean diagnosis ICD-10 yang dibutuhkan untuk pelaporan dan klaim JKN.

![Gambar 4.24 Instalasi Gawat Darurat dengan kategori triase merah, kuning, hijau, dan hitam](img/i07-igd.jpg)

![Gambar 4.25 Modul triase: input tanda vital dan perhitungan skor triase](img/i08-triase.jpg)

![Gambar 4.26 Rawat jalan: *booking* dan registrasi poliklinik terpadu](img/i09-rawat-jalan.jpg)

![Gambar 4.27 Pelayanan poli: pemanggilan antrean *live* dan daftar pasien per poli](img/i10-poli.jpg)

![Gambar 4.28 Rawat inap: admisi dan alokasi tempat tidur](img/i11-rawat-inap.jpg)

![Gambar 4.29 ICU dan *critical care*: peta tempat tidur dan tanda vital pasien](img/i13-icu.jpg)

![Gambar 4.30 Rehabilitasi medik (fisioterapi)](img/i31-rehab.jpg)

![Gambar 4.31 Gizi dan diet klinik: skrining malnutrisi (MST)](img/i23-gizi.jpg)

![Gambar 4.32 Telemedicine dan *virtual care*](img/i22-telemedicine.jpg)

### 4.4.3 Modul Penunjang Medis

![Gambar 4.33 Laboratorium (LIS) dan bank darah: order, spesimen, validasi, dan hasil](img/i14-laboratorium.jpg)

![Gambar 4.34 Radiologi dan *diagnostic imaging* terhubung PACS/DICOM (Orthanc)](img/i15-radiologi.jpg)

![Gambar 4.35 Farmasi rawat jalan: verifikasi resep, telaah, dan penyerahan obat](img/i16-apotek-ralan.jpg)

### 4.4.4 Modul Keuangan dan Penjaminan

![Gambar 4.36 Kasir: *billing* rawat jalan, total penerimaan, dan pembayaran](img/i17-kasir.jpg)

![Gambar 4.37 Manajemen klaim BPJS](img/i18-bpjs-klaim.jpg)

![Gambar 4.38 *Bridging* BPJS VClaim: cek kepesertaan, SEP, rujukan, dan rencana kontrol](img/i19-vclaim.jpg)

### 4.4.5 Interoperabilitas

![Gambar 4.39 *Bridging* SATUSEHAT (Kemenkes) berbasis FHIR — masih lingkungan *sandbox*](img/i20-satu-sehat.jpg)

![Gambar 4.40 *Integration Hub*: status seluruh koneksi eksternal (BPJS, Kemenkes, PACS, WhatsApp, dsb.)](img/i33-bridging-hub.jpg)

### 4.4.6 Manajemen, Mutu, dan Keamanan

![Gambar 4.41 Pusat laporan dan analitik: indikator rawat inap (BOR, LOS, TOI, BTO, NDR, GDR)](img/i21-laporan.jpg)

Indikator BOR, LOS, TOI, BTO, NDR, dan GDR merupakan indikator efisiensi pelayanan yang lazim digunakan dalam pelaporan rumah sakit di Indonesia; penghitungan otomatis mengurangi beban rekapitulasi manual unit rekam medis.

![Gambar 4.42 Keselamatan pasien: formulir pelaporan insiden (IKP)](img/i25-mutu.jpg)

![Gambar 4.43 Manajemen SDM dan shift](img/i26-sdm.jpg)

![Gambar 4.44 Inventori dan gudang](img/i24-inventory.jpg)

![Gambar 4.45 Multi-cabang: konsolidasi data antarcabang](img/i27-multi-branch.jpg)

![Gambar 4.46 CRM dan *patient engagement*: kampanye pesan ke pasien](img/i32-crm.jpg)

![Gambar 4.47 *Audit trail*: log seluruh aktivitas pengguna](img/i28-audit.jpg)

![Gambar 4.48 Manajemen pengguna dan peran (RBAC)](img/i29-user-management.jpg)

*Audit trail* mencatat siapa melakukan apa, kapan, dan dari alamat IP mana — termasuk upaya masuk yang gagal — sebagai pemenuhan prinsip akuntabilitas pada UU PDP dan Permenkes 24/2022.

![Gambar 4.49 *Blueprint* sistem: visi, prinsip dasar, dan peta jalan pengembangan](img/i30-blueprint.jpg)

## 4.5 Portal Karyawan

![Gambar 4.50 Halaman masuk Portal Karyawan: SSO Google, login NIP/divisi, dan akses cepat 34 divisi](img/k01-login.jpg)

![Gambar 4.51 Dasbor karyawan: profil 360°, lisensi (STR/SIP), dan menu sembilan modul inti](img/k02-dashboard.jpg)

![Gambar 4.52 Jadwal dan tukar *shift*](img/k03-jadwal-shift.jpg)

![Gambar 4.53 Absensi berbasis *geofencing*](img/k04-absensi-geofencing.jpg)

![Gambar 4.54 Pengajuan cuti, izin, dan persetujuan](img/k05-cuti-izin.jpg)

![Gambar 4.55 *Payroll* dan kompensasi (slip gaji)](img/k06-payroll.jpg)

![Gambar 4.56 Pengetahuan dan diklat](img/k07-diklat.jpg)

![Gambar 4.57 Kinerja KPI dan OPPE](img/k08-kinerja-kpi.jpg)

![Gambar 4.58 Komunikasi SBAR untuk serah terima antarpetugas](img/k09-komunikasi-sbar.jpg)

Absensi *geofencing* memastikan presensi hanya dapat dilakukan di area fasilitas, sedangkan modul SBAR (*Situation, Background, Assessment, Recommendation*) mendukung komunikasi efektif yang menjadi salah satu sasaran keselamatan pasien.

## 4.6 Kecerdasan Artifisial

Fitur AI (menu "AI & Tools") memanfaatkan Google Gemini untuk ringkasan klinis, saran diagnosis banding, laporan suara (*smart voice report*), dan audit kelengkapan klaim. Seluruh keluaran diberi penanda bahwa AI hanya berfungsi sebagai *clinical decision support* dan bukan diagnosis akhir, sejalan dengan rekomendasi Sutton et al. (2020) dan Topol (2019). Panggilan AI dilakukan melalui server dengan batas waktu dan anggaran waktu total sehingga kunci API tidak pernah terekspos ke peramban.

## 4.7 Pengujian

Kualitas kode dijaga melalui pemeriksaan tipe TypeScript, 91 kasus uji Vitest, 42 kasus uji Pytest untuk layanan Python, dan validasi migrasi Alembic yang dijalankan otomatis di CI setiap *pull request*. Pengujian ini sempat menemukan *bug* zona waktu (perbandingan tanggal UTC dengan WIB) pada statistik pasien baru harian, yang kemudian diperbaiki — menunjukkan manfaat pengujian otomatis pada sistem kesehatan yang sensitif terhadap waktu.

## 4.8 Pembahasan dan Keterbatasan

Dibandingkan sistem terpisah, pendekatan satu basis kode dengan basis data terpisah per aplikasi memberikan keseimbangan antara kemudahan pemeliharaan dan isolasi keamanan. Penggunaan *edge* menghilangkan kebutuhan server lokal sehingga biaya awal klinik dapat ditekan. Namun, sejumlah keterbatasan perlu dinyatakan secara jujur:

1. Sebagian modul masih bersifat simulasi atau menggunakan nilai contoh, dan integrasi BPJS/SATUSEHAT belum melalui sertifikasi produksi.
2. Sebagian data aplikasi masih disimpan sebagai *blob* JSON dan sebagian status di sisi klien (*localStorage*), sehingga perlu dinormalisasi ke skema relasional.
3. Data yang dikirim ke layanan AI belum melalui de-identifikasi otomatis, sehingga belum layak digunakan dengan data pasien nyata.
4. Pemantauan (*monitoring*), *backup* terjadwal, dan uji penetrasi formal belum diterapkan.
5. Saat pendokumentasian ditemukan galat pada modul Kamar Operasi (*maximum update depth exceeded*) sehingga modul tersebut tidak disertakan dalam makalah ini dan dijadwalkan untuk diperbaiki.

Rencana kesiapan produksi telah disusun dalam tujuh fase (lihat `docs/rencana-siap-produksi.md`).

---

# BAB V PENUTUP

## 5.1 Kesimpulan

1. MYITARU SIMK berhasil dirancang sebagai satu PWA yang melayani empat aplikasi (Web Publik, Aplikasi Pasien, Aplikasi Inti, Portal Karyawan) di atas Cloudflare Workers dengan basis data D1 terpisah per aplikasi.
2. Prototipe mencakup lebih dari 30 modul pelayanan, penunjang, keuangan, integrasi, dan manajemen yang selaras dengan kegiatan penyelenggaraan RME pada Permenkes 24/2022.
3. Keamanan diterapkan melalui RBAC, autentikasi terverifikasi server dengan PBKDF2, MFA, pemisahan domain, dan *audit trail*.
4. AI generatif diintegrasikan sebagai pendukung keputusan klinis dengan batasan peran yang jelas.

## 5.2 Saran

1. Menyelesaikan fase kesiapan produksi: normalisasi basis data, penghapusan data simulasi, sertifikasi integrasi SATUSEHAT dan BPJS.
2. Menerapkan de-identifikasi data sebelum dikirim ke layanan AI serta penilaian dampak pelindungan data pribadi (DPIA).
3. Melakukan uji usabilitas (misalnya *System Usability Scale*) dan evaluasi keberhasilan sistem menggunakan model DeLone & McLean pada klinik mitra.
4. Menambahkan pemantauan, *backup* otomatis, dan uji penetrasi berkala mengacu OWASP.

## 5.3 Rencana Kegiatan

| Tahap | Kegiatan | Perkiraan waktu |
|---|---|---|
| 1 | Perbaikan *bug* dan normalisasi data | Bulan 1–2 |
| 2 | Sertifikasi integrasi SATUSEHAT/BPJS | Bulan 2–3 |
| 3 | Keamanan, de-identifikasi AI, *monitoring* | Bulan 3–4 |
| 4 | Uji usabilitas dan pilot di klinik mitra | Bulan 4–6 |

---

# DAFTAR PUSTAKA

Biørn-Hansen, A., Majchrzak, T. A., & Grønli, T.-M. (2017). Progressive web apps: The possible web-native unifier for mobile development. In *Proceedings of the 13th International Conference on Web Information Systems and Technologies (WEBIST 2017)* (pp. 344–351). SciTePress. https://doi.org/10.5220/0006353703440351

Buntin, M. B., Burke, M. F., Hoaglin, M. C., & Blumenthal, D. (2011). The benefits of health information technology: A review of the recent literature shows predominantly positive results. *Health Affairs, 30*(3), 464–471. https://doi.org/10.1377/hlthaff.2011.0178

Chaudhry, B., Wang, J., Wu, S., Maglione, M., Mojica, W., Roth, E., Morton, S. C., & Shekelle, P. G. (2006). Systematic review: Impact of health information technology on quality, efficiency, and costs of medical care. *Annals of Internal Medicine, 144*(10), 742–752. https://doi.org/10.7326/0003-4819-144-10-200605160-00125

Davis, F. D. (1989). Perceived usefulness, perceived ease of use, and user acceptance of information technology. *MIS Quarterly, 13*(3), 319–340. https://doi.org/10.2307/249008

DeLone, W. H., & McLean, E. R. (2003). The DeLone and McLean model of information systems success: A ten-year update. *Journal of Management Information Systems, 19*(4), 9–30. https://doi.org/10.1080/07421222.2003.11045748

Grassi, P. A., Fenton, J. L., Newton, E. M., Perlner, R. A., Regenscheid, A. R., Burr, W. E., Richer, J. P., Lefkovitz, N. B., Danker, J. M., Choong, Y.-Y., Greene, K. K., & Theofanos, M. F. (2017). *Digital identity guidelines: Authentication and lifecycle management* (NIST Special Publication 800-63B). National Institute of Standards and Technology. https://doi.org/10.6028/NIST.SP.800-63b

Hevner, A. R., March, S. T., Park, J., & Ram, S. (2004). Design science in information systems research. *MIS Quarterly, 28*(1), 75–105. https://doi.org/10.2307/25148625

HL7 International. (2019). *HL7 FHIR Release 4 (v4.0.1)*. https://hl7.org/fhir/R4/

ISO/IEC. (2011). *ISO/IEC 25010:2011 Systems and software engineering — Systems and software Quality Requirements and Evaluation (SQuaRE) — System and software quality models*. International Organization for Standardization.

Kementerian Kesehatan RI. (2013). *Peraturan Menteri Kesehatan Nomor 82 Tahun 2013 tentang Sistem Informasi Manajemen Rumah Sakit*.

Kementerian Kesehatan RI. (2021). *Cetak biru strategi transformasi digital kesehatan 2024*. Kementerian Kesehatan Republik Indonesia.

Kementerian Kesehatan RI. (2022a). *Peraturan Menteri Kesehatan Nomor 24 Tahun 2022 tentang Rekam Medis*.

Kementerian Kesehatan RI. (2022b). *Peraturan Menteri Kesehatan Nomor 18 Tahun 2022 tentang Penyelenggaraan Satu Data Bidang Kesehatan melalui Sistem Informasi Kesehatan*.

Kementerian Kesehatan RI. (2022c). *Keputusan Menteri Kesehatan Nomor HK.01.07/MENKES/1423/2022 tentang Pedoman Variabel dan Meta Data pada Penyelenggaraan Rekam Medis Elektronik*.

Lehne, M., Sass, J., Essenwanger, A., Schepers, J., & Thun, S. (2019). Why digital medicine depends on interoperability. *npj Digital Medicine, 2*, 79. https://doi.org/10.1038/s41746-019-0158-1

Mandel, J. C., Kreda, D. A., Mandl, K. D., Kohane, I. S., & Ramoni, R. B. (2016). SMART on FHIR: A standards-based, interoperable apps platform for electronic health records. *Journal of the American Medical Informatics Association, 23*(5), 899–908. https://doi.org/10.1093/jamia/ocv189

OWASP Foundation. (2021). *OWASP Top 10:2021*. https://owasp.org/Top10/

Pressman, R. S., & Maxim, B. R. (2020). *Software engineering: A practitioner's approach* (9th ed.). McGraw-Hill Education.

Republik Indonesia. (2018). *Peraturan Presiden Nomor 82 Tahun 2018 tentang Jaminan Kesehatan*.

Republik Indonesia. (2022). *Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi*.

Republik Indonesia. (2023). *Undang-Undang Nomor 17 Tahun 2023 tentang Kesehatan*.

Sandhu, R. S., Coyne, E. J., Feinstein, H. L., & Youman, C. E. (1996). Role-based access control models. *Computer, 29*(2), 38–47. https://doi.org/10.1109/2.485845

Satyanarayanan, M. (2017). The emergence of edge computing. *Computer, 50*(1), 30–39. https://doi.org/10.1109/MC.2017.9

Shi, W., Cao, J., Zhang, Q., Li, Y., & Xu, L. (2016). Edge computing: Vision and challenges. *IEEE Internet of Things Journal, 3*(5), 637–646. https://doi.org/10.1109/JIOT.2016.2579198

Shortliffe, E. H., & Cimino, J. J. (Eds.). (2021). *Biomedical informatics: Computer applications in health care and biomedicine* (5th ed.). Springer. https://doi.org/10.1007/978-3-030-58721-5

Sommerville, I. (2016). *Software engineering* (10th ed.). Pearson.

Sutton, R. T., Pincock, D., Baumgart, D. C., Sadowski, D. C., Fedorak, R. N., & Kroeker, K. I. (2020). An overview of clinical decision support systems: Benefits, risks, and strategies for success. *npj Digital Medicine, 3*, 17. https://doi.org/10.1038/s41746-020-0221-y

Topol, E. J. (2019). High-performance medicine: The convergence of human and artificial intelligence. *Nature Medicine, 25*(1), 44–56. https://doi.org/10.1038/s41591-018-0300-7

Weed, L. L. (1968). Medical records that guide and teach. *New England Journal of Medicine, 278*(11), 593–600. https://doi.org/10.1056/NEJM196803142781105

World Health Organization. (2021). *Global strategy on digital health 2020–2025*. https://www.who.int/publications/i/item/9789240020924

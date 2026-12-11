"""Generator laporan proyek MYITARU SIMK (.docx).

Pakai: python3 scripts/makalah/buat_makalah.py . docs/makalah/Laporan-Proyek-MYITARU-SIMK.docx
Lalu:  python3 scripts/makalah/perbarui_daftar_isi.py <docx> <pdf>  (butuh LibreOffice, isi daftar isi & ekspor PDF)
"""
import sys
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

REPO = sys.argv[1]
OUT = sys.argv[2]
IMG = REPO + "/docs/konsep-3d/"

doc = Document()

# ---------- Format umum ----------
for s in doc.sections:
    s.page_height, s.page_width = Cm(29.7), Cm(21.0)
    s.left_margin, s.top_margin, s.right_margin, s.bottom_margin = Cm(4), Cm(4), Cm(3), Cm(3)

st = doc.styles["Normal"]
st.font.name = "Times New Roman"
st.font.size = Pt(12)
st.element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
st.paragraph_format.line_spacing = 1.5
st.paragraph_format.space_after = Pt(6)

for name, size in [("Heading 1", 14), ("Heading 2", 12), ("Heading 3", 12)]:
    h = doc.styles[name]
    h.font.name = "Times New Roman"
    rf = h.element.rPr.rFonts
    for a in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        if rf.get(qn(a)) is not None:
            del rf.attrib[qn(a)]
    for a in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rf.set(qn(a), "Times New Roman")
    h.font.size = Pt(size)
    h.font.bold = True
    h.font.color.rgb = RGBColor(0, 0, 0)
    h.paragraph_format.space_before = Pt(12)
    h.paragraph_format.space_after = Pt(6)
    h.paragraph_format.line_spacing = 1.5
doc.styles["Heading 1"].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
doc.styles["Heading 3"].font.italic = False

cap = doc.styles["Caption"]
cap.font.name = "Times New Roman"
cap.font.size = Pt(10)
cap.font.italic = False
cap.font.bold = False
cap.font.color.rgb = RGBColor(0, 0, 0)


def field(par, instr, placeholder="Klik kanan lalu pilih Update Field untuk menampilkan daftar."):
    r = par.add_run()
    b = OxmlElement("w:fldChar")
    b.set(qn("w:fldCharType"), "begin")
    t = OxmlElement("w:instrText")
    t.set(qn("xml:space"), "preserve")
    t.text = instr
    sep = OxmlElement("w:fldChar")
    sep.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t")
    txt.text = placeholder
    e = OxmlElement("w:fldChar")
    e.set(qn("w:fldCharType"), "end")
    r._r.append(b)
    r._r.append(t)
    r._r.append(sep)
    r._r.append(txt)
    r._r.append(e)


def P(text="", bold=False, italic=False, align=None, indent=True, size=None, after=None):
    p = doc.add_paragraph()
    if align == "c":
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    else:
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        if indent:
            p.paragraph_format.first_line_indent = Cm(1.25)
    if after is not None:
        p.paragraph_format.space_after = Pt(after)
    _runs(p, text, bold, italic, size)
    return p


def _runs(p, text, bold=False, italic=False, size=None):
    # **tebal** dan `kode` sederhana
    import re

    for part in re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text):
        if not part:
            continue
        if part.startswith("**"):
            r = p.add_run(part[2:-2])
            r.bold = True
        elif part.startswith("`"):
            r = p.add_run(part[1:-1])
            r.font.name = "Courier New"
            r.font.size = Pt(10.5)
        else:
            r = p.add_run(part)
            r.bold = bold
        r.italic = r.italic or italic
        if size:
            r.font.size = Pt(size)


def bullets(items, numbered=False):
    for i, it in enumerate(items, 1):
        if numbered:
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.75)
            p.paragraph_format.first_line_indent = Cm(-0.75)
            p.add_run(f"{i}.\t")
            p.paragraph_format.tab_stops.add_tab_stop(Cm(0.75))
        else:
            p = doc.add_paragraph(style="List Bullet")
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT if ("http" in it or ".md" in it or "docs/" in it) else WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.space_after = Pt(2)
        _runs(p, it)


def H1(t):
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE) if False else None
    h = doc.add_heading(t, level=1)
    return h


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


fig_n = [0]
tab_n = [0]


def figure(path, caption, width=14):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(path, width=Cm(width))
    fig_n[0] += 1
    c = doc.add_paragraph(style="Caption")
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    c.add_run("Gambar ")
    field(c, "SEQ Gambar \\* ARABIC", str(fig_n[0]))
    c.add_run(f". {caption}")


def table(header, rows, caption, widths=None):
    tab_n[0] += 1
    c = doc.add_paragraph(style="Caption")
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    c.add_run("Tabel ")
    field(c, "SEQ Tabel \\* ARABIC", str(tab_n[0]))
    c.add_run(f". {caption}")
    t = doc.add_table(rows=1, cols=len(header))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trPr.append(th)
    c.paragraph_format.keep_with_next = True
    for i, h in enumerate(header):
        cell = t.rows[0].cells[i]
        cell.text = ""
        r = cell.paragraphs[0].add_run(h)
        r.bold = True
        r.font.size = Pt(10.5)
        sh = OxmlElement("w:shd")
        sh.set(qn("w:val"), "clear")
        sh.set(qn("w:fill"), "D9E2F3")
        cell._tc.get_or_add_tcPr().append(sh)
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            par = cells[i].paragraphs[0]
            par.paragraph_format.line_spacing = 1.0
            _runs(par, v, size=10.5)
    for row in t.rows:
        for cell in row.cells:
            for par in cell.paragraphs:
                par.paragraph_format.line_spacing = 1.0
                par.paragraph_format.space_after = Pt(2)
    if widths:
        k = 14.0 / sum(widths)
        widths = [w * k for w in widths]
        t.autofit = False
        for i, w in enumerate(widths):
            t.columns[i].width = Cm(w)
        for row in t.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Cm(w)
    doc.add_paragraph()


# ---------- Halaman judul ----------
for _ in range(2):
    doc.add_paragraph()
P("LAPORAN PROYEK", bold=True, align="c", size=14, after=0)
P("PENGEMBANGAN MYITARU SIMK:", bold=True, align="c", size=16, after=0)
P(
    "SISTEM INFORMASI MANAJEMEN KLINIK DAN REKAM MEDIS ELEKTRONIK BERBASIS AI "
    "PADA ARSITEKTUR EDGE CLOUDFLARE",
    bold=True,
    align="c",
    size=14,
)
doc.add_paragraph()
lp = doc.add_paragraph()
lp.alignment = WD_ALIGN_PARAGRAPH.CENTER
lp.add_run().add_picture(REPO + "/public/logo-myitaru.png", width=Cm(3.5))
doc.add_paragraph()
P("Disusun oleh:", align="c", after=0)
P("Dimas Pangestu Putra Alifia", bold=True, align="c", after=0)
P("NIM: ……………………", align="c")
doc.add_paragraph()
P("PROGRAM STUDI REKAM MEDIS ELEKTRONIK DAN INFORMATIKA KESEHATAN", bold=True, align="c", after=0)
P("INSTITUT TARUMANAGARA", bold=True, align="c", after=0)
P("2026", bold=True, align="c")
page_break()

# ---------- Kata pengantar ----------
doc.add_heading("KATA PENGANTAR", level=1)
P(
    "Puji syukur penulis panjatkan kepada Tuhan Yang Maha Esa atas rahmat-Nya sehingga laporan proyek "
    "berjudul “Pengembangan MYITARU SIMK: Sistem Informasi Manajemen Klinik dan Rekam Medis Elektronik "
    "Berbasis AI pada Arsitektur Edge Cloudflare” dapat diselesaikan."
)
P(
    "Laporan ini menguraikan latar belakang, landasan regulasi, analisis dan perancangan, hasil "
    "implementasi, serta rencana pengembangan MYITARU SIMK menuju penggunaan produksi di rumah sakit "
    "dan klinik. Seluruh kode sumber, dokumentasi, dan visualisasi arsitektur tersedia di repositori "
    "GitHub proyek sehingga dapat dipelajari dan digunakan sebagai referensi."
)
P(
    "Penulis menyadari laporan ini masih memiliki kekurangan. Kritik dan saran yang membangun sangat "
    "diharapkan untuk penyempurnaan di masa mendatang."
)
p = P("Jakarta, Desember 2026", align=None, indent=False)
p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
p = P("Penulis", indent=False)
p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
page_break()

# ---------- Daftar isi ----------
doc.add_heading("DAFTAR ISI", level=1)
field(doc.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u')
page_break()
doc.add_heading("DAFTAR GAMBAR", level=1)
field(doc.add_paragraph(), 'TOC \\h \\z \\c "Gambar"')
doc.add_heading("DAFTAR TABEL", level=1)
field(doc.add_paragraph(), 'TOC \\h \\z \\c "Tabel"')
page_break()

# ---------- BAB I ----------
doc.add_heading("BAB I\nPENDAHULUAN", level=1)
doc.add_heading("1.1 Latar Belakang", level=2)
P(
    "Transformasi digital kesehatan di Indonesia menuntut setiap fasilitas pelayanan kesehatan "
    "menyelenggarakan rekam medis secara elektronik. Peraturan Menteri Kesehatan Nomor 24 Tahun 2022 "
    "tentang Rekam Medis mewajibkan fasilitas pelayanan kesehatan menyelenggarakan Rekam Medis "
    "Elektronik (RME) dan mengintegrasikannya dengan platform SATUSEHAT milik Kementerian Kesehatan. "
    "Di sisi lain, Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi menempatkan data "
    "kesehatan sebagai data pribadi yang bersifat spesifik sehingga pengelolaannya harus aman."
)
P(
    "Banyak klinik dan rumah sakit kecil masih memakai sistem yang terpisah-pisah: pendaftaran, rekam "
    "medis, farmasi, kasir, klaim BPJS, dan kepegawaian dikelola di aplikasi berbeda atau masih manual. "
    "Kondisi ini menyebabkan pencatatan ganda, antrean panjang, keterlambatan klaim, serta sulitnya "
    "memenuhi kewajiban pelaporan."
)
P(
    "MYITARU SIMK dikembangkan sebagai platform terpadu yang menggabungkan pelayanan pasien, RME, dan "
    "manajemen kepegawaian dalam satu aplikasi web progresif (PWA). Platform ini berjalan di jaringan "
    "edge Cloudflare, memisahkan data publik, klinis, dan kepegawaian ke database berbeda, serta "
    "memanfaatkan kecerdasan buatan (AI) Google Gemini untuk mendukung keputusan klinis dan audit klaim."
)
doc.add_heading("1.2 Rumusan Masalah", level=2)
bullets(
    [
        "Bagaimana merancang sistem informasi klinik terpadu yang melayani pasien, tenaga kesehatan, dan karyawan dalam satu platform?",
        "Bagaimana memisahkan akses dan data antaraplikasi agar data klinis tidak dapat diakses dari web publik?",
        "Bagaimana mengintegrasikan layanan nasional (BPJS, SATUSEHAT) dan AI secara aman dan jujur terhadap status integrasinya?",
        "Apa saja yang perlu dipenuhi agar sistem siap digunakan di rumah sakit dan klinik sungguhan?",
    ],
    numbered=True,
)
doc.add_heading("1.3 Tujuan", level=2)
bullets(
    [
        "Membangun platform MYITARU SIMK yang terdiri atas Web Publik, Aplikasi Pasien, App Inti (SIMK/RME), dan Portal Karyawan.",
        "Menerapkan arsitektur edge dengan isolasi domain dan database terpisah per aplikasi.",
        "Menyediakan modul klinis, penunjang, integrasi nasional, manajemen, dan AI klinis.",
        "Menyusun rencana bertahap agar sistem siap digunakan di lingkungan produksi.",
    ],
    numbered=True,
)
doc.add_heading("1.4 Manfaat", level=2)
bullets(
    [
        "**Bagi pasien:** pendaftaran daring, cek antrean, riwayat janji temu, tagihan, dan hasil pemeriksaan melalui aplikasi.",
        "**Bagi tenaga kesehatan:** satu aplikasi untuk pendaftaran, IGD, rawat jalan/inap, penunjang, farmasi, kasir, dan klaim.",
        "**Bagi manajemen:** data terpusat, audit trail, pusat komando real-time, dan dukungan multi-cabang.",
        "**Bagi akademik:** referensi terbuka tentang penerapan RME, integrasi FHIR, dan arsitektur edge di bidang informatika kesehatan.",
    ]
)
doc.add_heading("1.5 Ruang Lingkup", level=2)
P(
    "Laporan ini mencakup analisis kebutuhan, perancangan arsitektur, implementasi perangkat lunak, "
    "pengujian otomatis, dan rencana produksi. Integrasi dengan BPJS, PACS, dan tanda tangan elektronik "
    "masih berjalan dalam mode simulasi, sedangkan SATUSEHAT terhubung ke lingkungan sandbox. Data di "
    "repositori adalah data contoh (dummy)."
)
page_break()

# ---------- BAB II ----------
doc.add_heading("BAB II\nLANDASAN TEORI DAN REGULASI", level=1)
doc.add_heading("2.1 Rekam Medis Elektronik", level=2)
P(
    "Rekam medis adalah dokumen berisi data identitas pasien, pemeriksaan, pengobatan, tindakan, dan "
    "pelayanan lain yang telah diberikan kepada pasien. Permenkes 24/2022 mengatur bahwa rekam medis "
    "wajib diselenggarakan secara elektronik, dijaga keamanan dan kerahasiaannya, serta disimpan "
    "sekurang-kurangnya 25 tahun sejak kunjungan terakhir pasien."
)
doc.add_heading("2.2 Sistem Informasi Manajemen Rumah Sakit", level=2)
P(
    "Permenkes Nomor 82 Tahun 2013 mendefinisikan SIMRS sebagai sistem teknologi informasi komunikasi "
    "yang memproses dan mengintegrasikan seluruh alur proses pelayanan rumah sakit dalam bentuk jaringan "
    "koordinasi, pelaporan, dan prosedur administrasi. MYITARU SIMK menerapkan konsep ini untuk klinik "
    "dan rumah sakit, termasuk modul klinis dan administrasi."
)
doc.add_heading("2.3 Pelindungan Data Pribadi", level=2)
P(
    "UU 27/2022 menggolongkan data kesehatan sebagai data pribadi spesifik. Pengendali data wajib "
    "memiliki dasar pemrosesan yang sah, menjaga keamanan, menghormati hak subjek data, dan "
    "memberitahukan kegagalan pelindungan data paling lambat 3 × 24 jam. Penyelenggara sistem elektronik "
    "juga tunduk pada PP 71/2019 tentang Penyelenggaraan Sistem dan Transaksi Elektronik."
)
doc.add_heading("2.4 SATUSEHAT dan HL7 FHIR", level=2)
P(
    "SATUSEHAT adalah platform integrasi data kesehatan nasional milik Kementerian Kesehatan. Pertukaran "
    "data memakai standar HL7 FHIR (Fast Healthcare Interoperability Resources), yang memodelkan data "
    "klinis sebagai resource seperti Patient, Encounter, Condition, dan Observation yang dipertukarkan "
    "melalui REST API dengan autentikasi OAuth 2.0."
)
doc.add_heading("2.5 Bridging BPJS Kesehatan", level=2)
P(
    "Fasilitas kesehatan mitra BPJS Kesehatan berinteraksi dengan layanan seperti VClaim (penerbitan SEP "
    "dan rujukan), antrean daring, dan HFIS melalui web service yang memerlukan kredensial per fasilitas."
)
doc.add_heading("2.6 Progressive Web App dan Edge Computing", level=2)
P(
    "Progressive Web App (PWA) adalah aplikasi web yang dapat dipasang di perangkat dan bekerja seperti "
    "aplikasi native. Edge computing menjalankan kode di pusat data yang dekat dengan pengguna. Cloudflare "
    "Workers menjalankan JavaScript di jaringan edge, dengan Cloudflare D1 (database SQLite terkelola) "
    "dan Workers KV (penyimpanan kunci-nilai) sebagai penyimpanan."
)
doc.add_heading("2.7 Role-Based Access Control", level=2)
P(
    "Role-Based Access Control (RBAC) membatasi akses berdasarkan peran pengguna, bukan per individu "
    "(Sandhu dkk., 1996). Pada sistem kesehatan, RBAC memastikan setiap tenaga kesehatan hanya mengakses "
    "modul dan data yang sesuai dengan tugasnya."
)
doc.add_heading("2.8 Kecerdasan Buatan untuk Dukungan Keputusan Klinis", level=2)
P(
    "Model bahasa besar seperti Google Gemini dapat membantu merangkum catatan klinis, menyusun draf "
    "dokumentasi, dan memeriksa kelengkapan klaim. WHO (2021) menekankan bahwa AI di bidang kesehatan "
    "harus tetap berada di bawah kendali manusia, transparan, dan akuntabel. Karena itu, keluaran AI di "
    "MYITARU SIMK selalu berstatus saran dan memerlukan persetujuan dokter."
)
page_break()

# ---------- BAB III ----------
doc.add_heading("BAB III\nANALISIS DAN PERANCANGAN SISTEM", level=1)
doc.add_heading("3.1 Gambaran Umum Sistem", level=2)
P(
    "MYITARU SIMK terdiri atas empat aplikasi yang dibangun dari satu basis kode dan dilayani oleh satu "
    "Worker Cloudflare bernama `myitaru-app`. Setiap aplikasi memiliki subdomain sendiri."
)
table(
    ["Aplikasi", "Domain", "Pengguna", "Fitur utama"],
    [
        ["Web Publik", "db-publik.myitaru.my.id", "Pasien & masyarakat", "Pendaftaran daring, cek antrean, jadwal dokter, verifikasi QR"],
        ["Aplikasi Pasien", "db-publik.myitaru.my.id/mobile", "Pasien terdaftar", "Akun, riwayat/ubah janji temu, tagihan, hasil lab, resume ke WhatsApp"],
        ["App Inti (SIMK/RME)", "db-inti.myitaru.my.id", "Tenaga medis & staf", "Pendaftaran, IGD, rawat jalan/inap, OK, ICU, lab, radiologi, farmasi, kasir, BPJS, SATUSEHAT"],
        ["Portal Karyawan", "db-karyawan.myitaru.my.id", "Karyawan 34 divisi", "Absensi geofencing, shift, cuti, slip gaji, SBAR, helpdesk"],
    ],
    "Empat aplikasi dalam platform MYITARU SIMK",
    [3, 4, 3, 5.5],
)
figure(IMG + "arsitektur-3d-hd.jpg", "Konsep arsitektur 3D MYITARU SIMK")
P(
    "Gambar 1 memperlihatkan tiga lapisan sistem: lapisan aplikasi (empat PWA), lapisan edge (Worker "
    "dengan isolasi domain), dan lapisan data (empat database D1 dan Workers KV). Integrasi eksternal "
    "berada di sekeliling Worker, sedangkan backend Python berada pada tahap migrasi bertahap."
)

doc.add_heading("3.2 Arsitektur Sistem", level=2)
figure(IMG + "gambaran-sistem-hd.jpg", "Gambaran sistem dan aliran data")
P(
    "Pengguna mengakses subdomain masing-masing (1). Router domain di Worker memeriksa domain dan path "
    "berdasarkan aturan `access.ts` (2). Request API diteruskan ke Express (3) yang membaca dan menulis "
    "data melalui lapisan persistensi ke database D1 yang sesuai (4). Halaman dan aset statis disajikan "
    "dari Workers KV (5). Firebase Cloud Messaging mengirim notifikasi push langsung ke perangkat."
)

doc.add_heading("3.3 Alur Request", level=2)
P("Setiap request yang masuk ke Worker diperiksa secara berurutan melalui lima tahap berikut.")
table(
    ["No", "Tahap", "Aturan", "Hasil"],
    [
        ["1", "Normalisasi domain", "Domain berawalan `www.` dialihkan ke domain utama", "301"],
        ["2", "Halaman awal", "Akses `/` di domain inti/karyawan dialihkan ke halaman awalnya", "302"],
        ["3", "Kontrol akses", "Path dicocokkan dengan daftar yang diizinkan per domain (`access.ts`)", "404 bila akses silang"],
        ["4", "API `/api/*`", "State dimuat dari D1, diproses Express, disimpan kembali via `waitUntil`", "200 JSON"],
        ["5", "Aset & halaman", "File diambil dari Workers KV; rute SPA dijawab `index.html`", "200 HTML"],
    ],
    "Tahapan pemrosesan request di Worker",
    [1, 3.2, 8, 3],
)
figure(IMG + "alur-request-hd.jpg", "Visualisasi 3D alur request melewati lima gerbang pemeriksaan")

doc.add_heading("3.4 Rancangan Modul", level=2)
bullets(
    [
        "**Rekam Medis Elektronik:** SOAP, triase, ICU, rehabilitasi medik, gizi, CSSD.",
        "**Penunjang:** laboratorium, radiologi (Orthanc/PACS), farmasi rawat jalan dan inap.",
        "**Integrasi nasional:** BPJS VClaim, Vedika, HFIS, dan Kemenkes SATUSEHAT (FHIR).",
        "**Manajemen:** inventori, SDM, keselamatan pasien, CRM, multi-cabang, audit trail, pusat komando.",
        "**AI klinis:** dukungan keputusan klinis, AI scribe dengan persetujuan dokter, audit klaim BPJS, agen pra- dan pasca-kunjungan.",
        "**Layanan pasien:** check-in daring dengan QR bertanda tangan, pengingat minum obat via WhatsApp, verifikasi dokumen ber-QR.",
    ]
)

doc.add_heading("3.5 Rancangan Basis Data", level=2)
P(
    "Data dipisahkan ke empat database Cloudflare D1 agar data publik, klinis, kepegawaian, dan akun "
    "pasien tidak tercampur. Skema asli disusun dalam MySQL lalu dikonversi otomatis ke SQLite untuk D1."
)
table(
    ["Database D1", "Isi modul", "Jumlah tabel"],
    [
        ["myitaru-web-publik", "Portal, telemedicine, CRM", "27"],
        ["myitaru-app-inti", "Auth, RME, ICU, OK, inventori, SATUSEHAT, dll. (15 modul)", "136"],
        ["myitaru-app-karyawan", "SDM", "12"],
        ["myitaru-app-pasien", "Pasien, janji temu, tagihan", "3"],
    ],
    "Pembagian database",
    [4.5, 8.5, 2.5],
)

doc.add_heading("3.6 Rancangan Keamanan", level=2)
bullets(
    [
        "**Isolasi domain:** web publik tidak dapat membuka halaman atau API aplikasi inti dan portal karyawan; kode aplikasi internal dipisah ke bundel terpisah yang tidak dimuat di web publik.",
        "**Autentikasi:** sesi staf ditandatangani HMAC dan kata sandi disimpan dengan hash PBKDF2; MFA untuk peran klinis dan admin.",
        "**Otorisasi:** RBAC per modul ditegakkan di sisi server.",
        "**Perlindungan formulir publik:** Cloudflare Turnstile dan pembatasan laju request.",
        "**Kerahasiaan konfigurasi:** secret disimpan sebagai secret Worker, tidak di dalam kode.",
        "**Rantai pasok:** Dependabot dan CodeQL memeriksa dependensi dan kode secara berkala.",
    ]
)

doc.add_heading("3.7 Teknologi yang Digunakan", level=2)
table(
    ["Lapisan", "Teknologi"],
    [
        ["Frontend", "React 19, TypeScript, Vite 6, Tailwind CSS 4, PWA"],
        ["API", "Express 4 (berjalan di Worker dengan nodejs_compat dan di Node.js untuk pengembangan)"],
        ["Edge & data", "Cloudflare Workers, D1, Workers KV, cron trigger"],
        ["Backend migrasi", "Python FastAPI, SQLAlchemy, Alembic, Pydantic"],
        ["AI", "Google Gemini melalui SDK @google/genai"],
        ["Integrasi", "SATUSEHAT (FHIR), BPJS, Fonnte (WhatsApp), Firebase Cloud Messaging, Cloudflare Turnstile"],
        ["Kualitas", "node:test, pytest, ESLint, Prettier, GitHub Actions, CodeQL, Dependabot"],
    ],
    "Teknologi yang digunakan",
    [3.5, 12],
)
page_break()

# ---------- BAB IV ----------
doc.add_heading("BAB IV\nIMPLEMENTASI DAN HASIL", level=1)
doc.add_heading("4.1 Hasil Implementasi", level=2)
P(
    "Keempat aplikasi telah berjalan di domain produksi Cloudflare. Basis kode frontend terdiri atas "
    "lebih dari 260 komponen React yang mencakup seluruh modul pada subbab 3.4. Layanan API bersama "
    "ditempatkan di `src/server/` sehingga dapat dipakai oleh server Express maupun Worker."
)
table(
    ["Fitur", "Status"],
    [
        ["Empat aplikasi di subdomain db-*", "Berjalan di Cloudflare Workers"],
        ["Isolasi domain & RBAC server-side", "Berjalan"],
        ["Persistensi ke D1", "Berjalan (disimpan per store di tabel app_state)"],
        ["Check-in QR, verifikasi dokumen QR", "Berjalan"],
        ["WhatsApp (Fonnte) & pengingat obat", "Berjalan"],
        ["SATUSEHAT", "Terhubung ke sandbox"],
        ["BPJS, PACS, BSrE, pembayaran", "Mode simulasi, berlabel jelas"],
        ["AI klinis (Gemini)", "Berjalan, keluaran butuh persetujuan dokter"],
        ["Backend Python", "Fondasi & pilot, belum menerima trafik produksi"],
    ],
    "Status implementasi fitur",
    [8, 7.5],
)

doc.add_heading("4.2 Pengujian", level=2)
P(
    "Pengujian dilakukan secara otomatis pada setiap perubahan melalui GitHub Actions. Pipeline CI "
    "menjalankan pemeriksaan tipe TypeScript, unit test TypeScript, unit test Python, migrasi basis "
    "data Alembic, build image Docker backend, dan build produksi."
)
table(
    ["Pengujian", "Hasil"],
    [
        ["Pemeriksaan tipe TypeScript (tsc --noEmit)", "Tanpa error"],
        ["Lint (ESLint)", "Tanpa temuan"],
        ["Unit test TypeScript (node:test)", "91 dari 91 lulus"],
        ["Unit test Python (pytest)", "42 dari 42 lulus"],
        ["Migrasi Alembic", "Berhasil"],
        ["Build produksi (Vite + esbuild)", "Berhasil"],
        ["Audit dependensi (npm audit)", "0 kerentanan"],
    ],
    "Hasil pengujian",
    [9, 6.5],
)
P(
    "Pengujian juga menemukan dan memperbaiki satu cacat: penghitungan “pasien baru hari ini” di pusat "
    "komando membandingkan waktu pendaftaran dalam UTC dengan tanggal WIB, sehingga pasien yang mendaftar "
    "pukul 00.00–07.00 WIB tidak terhitung. Perbaikannya mengonversi waktu ke tanggal WIB sebelum "
    "dibandingkan."
)

doc.add_heading("4.3 Deployment", level=2)
P(
    "Aplikasi dibangun dengan Vite, aset diunggah ke Workers KV, lalu Worker di-deploy dengan Wrangler. "
    "Secret (kunci AI, rahasia sesi, token integrasi) dipasang sebagai secret Worker. Untuk pengembangan "
    "lokal, aplikasi dapat dijalankan dengan Node.js atau Docker. Panduan lengkap tersedia di README "
    "repositori."
)

doc.add_heading("4.4 Evaluasi dan Keterbatasan", level=2)
P("Audit terhadap kesiapan produksi menghasilkan temuan berikut.")
table(
    ["Temuan", "Dampak", "Tingkat"],
    [
        ["Data API disimpan sebagai satu blob JSON per store", "Risiko tertimpa saat penyimpanan bersamaan, tidak ada riwayat per baris, lambat saat data besar", "Kritis"],
        ["34 komponen integrasi masih simulasi", "Belum ada pertukaran data nyata dengan BPJS, PACS, BSrE", "Kritis"],
        ["Nilai cadangan bawaan (mis. nomor rujukan, nomor SEP contoh)", "Berbahaya untuk klaim dan dokumen resmi", "Kritis"],
        ["URL SATUSEHAT sandbox ditulis langsung di kode", "Belum siap lingkungan produksi", "Tinggi"],
        ["Pemakaian localStorage yang luas", "Berpotensi menyimpan data pasien di perangkat", "Tinggi"],
        ["Data klinis dikirim ke AI tanpa de-identifikasi", "Risiko privasi", "Tinggi"],
        ["Belum ada monitoring, backup teruji, dan staging", "Sulit mendeteksi gangguan dan memulihkan data", "Tinggi"],
    ],
    "Temuan evaluasi kesiapan produksi",
    [5.5, 7.5, 2.5],
)
page_break()

# ---------- BAB V ----------
doc.add_heading("BAB V\nRENCANA PENGEMBANGAN MENUJU PRODUKSI", level=1)
P(
    "Berdasarkan temuan pada subbab 4.4, disusun rencana bertahap agar MYITARU SIMK aman digunakan dengan "
    "data pasien asli di rumah sakit dan klinik."
)
table(
    ["Fase", "Kegiatan utama", "Perkiraan"],
    [
        ["0. Keputusan dasar", "Memilih satu backend utama, lokasi data, model SaaS atau per fasilitas, dan cakupan MVP", "1–2 minggu"],
        ["1. Fondasi data", "Tabel relasional, transaksi, audit trail permanen, retensi 25 tahun, menghapus nilai cadangan palsu", "4–6 minggu"],
        ["2. Keamanan & privasi", "MFA wajib, tinjau RBAC, data pasien tidak disimpan di browser, enkripsi, de-identifikasi data untuk AI, uji penetrasi", "3–4 minggu"],
        ["3. Integrasi nyata", "SATUSEHAT dan BPJS produksi, tanda tangan elektronik, PACS, WhatsApp Business, pembayaran", "4–8 minggu"],
        ["4. Kualitas", "Test end-to-end, uji beban, User Acceptance Test bersama tenaga kesehatan", "Berkelanjutan"],
        ["5. Operasional", "Lingkungan staging, monitoring dan alert, backup dengan uji pemulihan, prosedur saat sistem tidak tersedia", "2–3 minggu"],
        ["6. Kepatuhan", "Permenkes 24/2022, UU PDP, pendaftaran PSE, kebijakan privasi, perjanjian dengan fasilitas", "Paralel"],
        ["7. Pilot", "Uji coba di satu klinik secara paralel dengan sistem lama selama 2–4 minggu", "2–4 minggu"],
    ],
    "Rencana pengembangan menuju produksi",
    [3.5, 9.5, 2.5],
)
P(
    "Dengan tim 2–4 pengembang, perkiraan waktu hingga pilot pertama adalah 4–6 bulan, belum termasuk "
    "waktu tunggu persetujuan BPJS, SATUSEHAT, dan pendaftaran PSE. Prioritas pertama adalah menghapus "
    "nilai cadangan palsu dan menonaktifkan modul simulasi di lingkungan produksi, karena pekerjaannya "
    "kecil tetapi risikonya paling besar."
)
page_break()

# ---------- BAB VI ----------
doc.add_heading("BAB VI\nPENUTUP", level=1)
doc.add_heading("6.1 Kesimpulan", level=2)
bullets(
    [
        "MYITARU SIMK berhasil dibangun sebagai platform terpadu berisi empat aplikasi (Web Publik, Aplikasi Pasien, App Inti, Portal Karyawan) dari satu basis kode.",
        "Arsitektur edge Cloudflare dengan isolasi domain dan database D1 terpisah berhasil memisahkan data publik, klinis, dan kepegawaian.",
        "Integrasi SATUSEHAT (sandbox), WhatsApp, dan AI klinis telah berjalan; integrasi BPJS, PACS, dan tanda tangan elektronik masih simulasi dan diberi label jelas.",
        "Pengujian otomatis (91 test TypeScript dan 42 test Python) serta CI menjaga kualitas setiap perubahan.",
        "Sistem belum siap untuk data pasien asli; diperlukan pembenahan penyimpanan data, integrasi nyata, keamanan, operasional, dan kepatuhan sesuai rencana pada Bab V.",
    ],
    numbered=True,
)
doc.add_heading("6.2 Saran", level=2)
bullets(
    [
        "Memprioritaskan migrasi penyimpanan ke tabel relasional dengan audit trail sebelum menerima data pasien asli.",
        "Melakukan uji penetrasi oleh pihak ketiga dan menyusun penilaian dampak pelindungan data pribadi.",
        "Melibatkan dokter, perawat, petugas rekam medis, farmasi, dan kasir dalam pengujian penerimaan pengguna.",
        "Mengajukan kredensial produksi BPJS dan SATUSEHAT sejak awal karena proses persetujuannya memakan waktu.",
        "Mengembangkan test end-to-end untuk alur klinis utama dari pendaftaran hingga klaim.",
    ]
)
page_break()

# ---------- Daftar pustaka ----------
doc.add_heading("DAFTAR PUSTAKA", level=1)
refs = [
    "Cloudflare. (2026). *Cloudflare D1 documentation*. https://developers.cloudflare.com/d1/",
    "Cloudflare. (2026). *Cloudflare Workers documentation*. https://developers.cloudflare.com/workers/",
    "Google. (2026). *Gemini API documentation*. https://ai.google.dev/gemini-api/docs",
    "HL7 International. (2019). *FHIR Release 4 (R4)*. https://hl7.org/fhir/R4/",
    "Kementerian Kesehatan Republik Indonesia. (2026). *SATUSEHAT Platform: Dokumentasi interoperabilitas*. https://satusehat.kemkes.go.id/platform/docs/",
    "Menteri Kesehatan Republik Indonesia. (2013). *Peraturan Menteri Kesehatan Nomor 82 Tahun 2013 tentang Sistem Informasi Manajemen Rumah Sakit*.",
    "Menteri Kesehatan Republik Indonesia. (2022). *Peraturan Menteri Kesehatan Nomor 24 Tahun 2022 tentang Rekam Medis*.",
    "Pemerintah Republik Indonesia. (2019). *Peraturan Pemerintah Nomor 71 Tahun 2019 tentang Penyelenggaraan Sistem dan Transaksi Elektronik*.",
    "Pemerintah Republik Indonesia. (2022). *Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi*.",
    "Sandhu, R. S., Coyne, E. J., Feinstein, H. L., & Youman, C. E. (1996). Role-based access control models. *Computer, 29*(2), 38–47. https://doi.org/10.1109/2.485845",
    "World Health Organization. (2021). *Ethics and governance of artificial intelligence for health: WHO guidance*. World Health Organization.",
    "World Health Organization. (2021). *Global strategy on digital health 2020–2025*. World Health Organization.",
]
for r in refs:
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.left_indent = Cm(1.25)
    p.paragraph_format.first_line_indent = Cm(-1.25)
    import re

    for part in re.split(r"(\*[^*]+\*)", r):
        if part.startswith("*") and part.endswith("*"):
            p.add_run(part[1:-1]).italic = True
        elif part:
            p.add_run(part)

# ---------- Lampiran ----------
page_break()
doc.add_heading("LAMPIRAN", level=1)
doc.add_heading("Lampiran A. Repositori dan Dokumentasi", level=2)
bullets(
    [
        "Repositori kode sumber: https://github.com/dimzzthareza231-design/MYITARU-APP",
        "Panduan instalasi dan deploy: README.md",
        "Panduan kontribusi: CONTRIBUTING.md; kebijakan keamanan: SECURITY.md",
        "Rencana siap produksi: docs/rencana-siap-produksi.md",
        "Visualisasi 3D interaktif: docs/konsep-3d/",
    ]
)

# ---------- Nomor halaman ----------
for s in doc.sections:
    fp = s.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    field(fp, "PAGE", "1")

doc.save(OUT)
print("ok", fig_n[0], "gambar", tab_n[0], "tabel")

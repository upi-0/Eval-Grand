# Eval Grand — Product & System Master Plan

> **Ringkasan Eksekutif:** **Eval Grand** adalah platform akuntabilitas publik berbasis AI yang menjembatani keluhan warga di media sosial dengan tindak lanjut Pemerintah Daerah (Pemda) dan Aparat Penegak Hukum (APH). Sistem ini memantau media sosial, memvalidasi fakta dan konteks laporan, menerbitkan laporan yang telah teredaksi ke forum publik independen, serta mengaudit kecepatan dan substansi reaksi pemerintah secara transparan.

---

## 1. Latar Belakang & Akar Masalah

Berdasarkan kajian pada [abstract.md](./abstract.md), terdapat ketimpangan struktural antara perilaku pelaporan masyarakat dan mekanisme kanal resmi pemerintah:

1. **Sisi Masyarakat — Fenomena *"No Viral No Justice"*:**
   Masyarakat lebih memilih mengeluh di media sosial daripada kanal formal (seperti forum daerah, hotline, atau SP4N-LAPOR!) karena media sosial dianggap lebih cepat memicu perhatian dan pengawasan publik.
2. **Sisi Pemerintah — Hambatan Birokrasi:**
   Kanal resmi menuntut verifikasi identitas, kategorisasi jelas, dan data pendukung, sementara di internal birokrasi masih terjadi ketidaksiapan adaptasi aparatur, keterlambatan tindak lanjut, dan kurangnya sosialisasi SLA kepada publik.
3. **Dilema Tekanan Viralitas:**
   Respons pemerintah yang reaktif terhadap isu viral menimbulkan dua risiko besar:
   - **Ketimpangan Keadilan:** Kasus non-viral yang valid dan mendesak sering terabaikan.
   - ***Trial by Social Media*:** Opini publik bergerak lebih cepat dari pemeriksaan formal, berpotensi melanggar asas praduga tak bersalah (*presumption of innocence*) dan mengganggu *due process of law*.

---

## 2. Ruang Lingkup & Posisi Sistem

| Dimensi | Keputusan Desain | Alasan & Dampak |
| :--- | :--- | :--- |
| **Cakupan Masalah** | **Hybrid** (Layanan Publik/Infrastruktur Pemda + Pengaduan Hukum/Pelanggaran Aparat) dengan **Klasifikasi Tingkat Sensitivitas** | Menjawab kebutuhan layanan harian sekaligus isu penegakan hukum di `abstract.md`, namun memisahkan perlakuan privasi dan moderasi untuk kasus sensitif. |
| **Cakupan Wilayah** | **Single-Pilot Region** (1 Kota/Kabupaten percontohan) | Peta wilayah serta direktori OPD/Polres/Instansi Vertikal lokal membuat validasi `Location` dan routing wewenang jauh lebih presisi untuk MVP Hackathon. |
| **Model Platform** | **Standalone Dual-View Forum** | Satu platform mandiri dengan **Public Accountability View** (terbuka untuk publik) dan **Internal Pemda View** (ruang kerja OPD/APH untuk menindaklanjuti tiket). |
| **Tata Kelola (Governance)** | **Operator Independen** (Civic Tech / Ombudsman / Kampus / NGO) + **Immutable Audit Log** | Mencegah konflik kepentingan dan penyensoran. Pemda hanya berperan sebagai *OPD Responder* (tidak bisa menghapus/menahan laporan); setiap keputusan moderasi tercatat alasannya secara publik. |

---

## 3. Arsitektur 4 Pilar Fitur

```text
[Sosial Media: X, IG, FB]
   │  (Post, Comments, User)
   ▼
1. CRAWL & ENRICH
   │  Ekstraksi teks/media + fakta tambahan dari Comments + sinyal kredibilitas User (internal)
   ▼
2. AI VALIDATE & GUARDRAILS
   │  Location • Context • Date • Relevance • Anti-Repost/Hoax • PII Redaction
   ├──► Belum Valid / Minim Bukti ──► Antrean Anonim "Butuh Bukti Tambahan" (Teragregasi)
   ├──► Sensitif / Abu-abu ─────────► Verifikator Independen (Tiered Confidence Gate)
   └──► Lolos Validasi ─────────────► Prioritas Skor (Urgensi + Bukti + Clustering, bukan Like)
   ▼
3. REPORT (Standalone Dual-View Forum)
   ├──► Public View: Teredaksi, Moderated Evidence-Only & Tombol Sanggah
   └──► Internal Pemda/OPD View: Dossier Lengkap + Routing Kewenangan Lokal
   ▼
4. RECORD & AI AUDIT
      Public SLA Clock • Auto-Escalation • AI Audit Kualitas Balasan • Proof-of-Action
```

### Pilar 1A: Crawl Gather (`X, IG, FB — Post, Comments, User`)
- **Post:** Mengambil konten utama (teks, foto/video, timestamp unggahan, tautan sumber) dalam radius topik dan wilayah pilot.
- **Comments:** Dimanfaatkan oleh AI untuk melengkapi konteks yang sering hilang di caption utama (misalnya warga menyebutkan nama jalan, patokan lokasi, atau waktu kejadian di kolom komentar).
- **User:** Metadata akun dianalisis **hanya di lapisan internal** untuk mendeteksi pola bot, buzzer, atau *coordinated inauthentic behavior* sebagai bobot kepercayaan sinyal. Profil akun warga **tidak** dipublikasikan demi keamanan dan privasi.

### Pilar 2A: First Validate (`caption, thumbnail`)
1. **Thumbnail:**
    - Apakah Thumbnail matching dengan Caption.
    - Apakah Thumbnail cocok dengan kriteria postingan yang harus ditindak lanjuti.
2. **Caption:**
    - Apakah Caption cocok dengan kriteria postingan yang harus ditindak lanjuti.
    - Validasi Caption harus meliputi konteks nyata, adanya informasi lokasi seperti kecamatan, dll.

### Pilar 1B: Crawl Fullfill (`Comments, OCR, Frames`)
1. **Frames:** Mengambil Maximal 3 frame dari sebuah Postingan.
    - Jika postingan merupakan Video. Mengambil 3 Frame: 2 Frame di timestamp acak + thumbnail.
    - Jika postingan hanya berupa Foto. Mengambil 1 Frame: Foto Postingan.
2. **OCR:** Mengekstrak teks di setiap Frame guna mendapatkan konteks yang lebih banyak.
3. **Comments:** Dimanfaatkan oleh AI untuk melengkapi konteks yang sering hilang di caption utama (misalnya warga menyebutkan nama jalan, patokan lokasi, atau waktu kejadian di kolom komentar).
4. **Fields:** Mengelengkapi seluruh data wajib seperti caption, image thumbnail, tanggal diupload, uploader.

### Pilar 2B: Second Validate (`Location, Context, Date, Relevance` + Guardrails)
1. **Validasi 4 Dimensi:**
   - **Location:** Pencocokan entitas lokasi (kecamatan, kelurahan, nama jalan, fasilitas umum) terhadap peta wilayah pilot dan kewenangan (Pemdaa vs Polda vs Polres).
   - **Date:** Memastikan waktu kejadian aktual dan menyaring repost video/foto kejadian lama.
   - **Context:** Pemahaman maksud keluhan (membedakan aduan nyata, sarkasme, opini politik umum, atau berita ulang).
   - **Relevance:** Pemetaan ke kategori OPD/instansi yang berwenang.
2. **Skoring Prioritas Anti-*"No Viral No Justice"*:**
   - **Viralitas dipisahkan dari Urgensi & Validitas.**
   - Skor prioritas dihitung dari: **Tingkat Dampak/Urgensi** (risiko keselamatan jiwa, jumlah terdampak, indikasi pelanggaran) + **Kelengkapan Bukti** + **Clustering Laporan Unik** (banyaknya warga berbeda yang melaporkan isu yang sama menaikkan bobot, bukan jumlah *like* atau *retweet*).
3. **Pencegahan *Trial by Social Media* (Publishing Gate):**
   - **Gating Publikasi:** Hanya laporan yang lolos validasi yang dipublikasikan sebagai thread forum. Unggahan mentah yang belum terverifikasi atau minim bukti masuk ke daftar teragregasi **"Butuh Bukti Tambahan"** secara anonim.
   - **Tiered Confidence Gate:** Laporan Layanan Publik dengan skor keyakinan AI tinggi terbit otomatis; laporan **Sensitif/Hukum** atau kasus dengan keyakinan AI abu-abu (indikasi sarkasme/repost lama) wajib disetujui **Verifikator Independen** terlebih dahulu.

### Pilar 3: Report (`Standalone Dual-View Forum`)
- **Public Accountability View:** Seluruh laporan yang lolos terbit terbuka untuk publik dalam format thread terstruktur (kategori, lokasi tervalidasi, ringkasan kronologi teredaksi, instansi tertuju, dan status penanganan).
- **Internal Pemda / OPD View:** Tampilan kerja khusus aparatur OPD/APH sesuai routing wilayah dan kewenangan untuk melihat dossier lengkap, bukti pendukung, dan mengirim tindak lanjut resmi.
- **Moderated Evidence-Only & Sanggah (Aturan Interaksi Publik):**
  - Warga **tidak** dapat menulis komentar bebas di thread forum (mencegah *trial by social media* berpindah dari media sosial ke Eval Grand).
  - Warga dapat berkontribusi melalui dua aksi terstruktur:
    1. **Tambah Bukti:** Mengirim foto/lokasi/kronologi tambahan (tetap melewati pipeline AI Validation & PII Redaction).
    2. **Sanggah Penyelesaian:** Mengajukan sanggahan terstruktur apabila instansi mengklaim laporan *"Selesai"* padahal kondisi di lapangan belum tertangani.

### Pilar 4: Record (`Government Reaction & AI Audit`)
1. **Public SLA Clock & Auto-Escalation:**
   - Setiap laporan memiliki batas waktu respon (*Service Level Agreement*) sesuai tingkat urgensi kategorinya.
   - Jika instansi melewati batas SLA tanpa respon, status otomatis berubah menjadi **`Overdue / Unanswered`**, tercatat di **Scorecard Akuntabilitas Publik Instansi**, dan memicu notifikasi eskalasi ke atasan OPD/pimpinan daerah.
2. **AI Reaction Quality Audit:**
   - AI menilai substansi balasan instansi di forum untuk mencegah praktik *"asal balas demi menggugurkan timer SLA"*.
   - Balasan normatif/template (mis. *"Terima kasih, laporan sudah kami terima dan akan dikoordinasikan"*) ditandai sebagai **`Respon Normatif — Butuh Rencana Aksi`**, bukan respon substantif, hingga instansi mencantumkan tindakan nyata, jadwal pengerjaan, atau PIC.
3. **Proof-of-Action & *Due Process* Exception:**
   - Untuk menutup kasus Layanan Publik menjadi **`Selesai`**, instansi wajib melampirkan bukti penyelesaian (mis. foto perbaikan/berita acara).
   - Khusus kasus **Sensitif/Hukum**, instansi tidak diwajibkan membuka detail materi penyidikan ke publik; cukup menampilkan status prosedural terverifikasi (mis. *"Dalam Penyelidikan — No. Reg X"*) agar prinsip *due process of law* tetap terjaga.

---

## 4. Rencana Demo Hackathon (3-Act Live Demo)

Alur presentasi berdurasi 5–7 menit dirancang untuk membuktikan bahwa Eval Grand menyelesaikan kedua sisi dilema pada `abstract.md`:

- **Act 1 — Memutus *"No Viral No Justice"*:**
  Menampilkan sebuah postingan warga ber-engagement rendah (hanya 2 likes) tentang infrastruktur rusak/bahaya keselamatan yang caption-nya tidak lengkap, namun informasi jalan dan waktunya ditemukan AI di dalam `Comments`. Sistem memvalidasi, mengelompokkan dengan laporan serupa, dan menempatkannya di prioritas tinggi menuju OPD terkait.
- **Act 2 — Mencegah *"Trial by Social Media"*:**
  Menampilkan postingan viral bermuatan sensitif/dugaan pelanggaran hukum atau indikasi repost lama + data pribadi (PII). Sistem menyaring repost/hoax, meredaksi identitas individu, menahan publikasi mentah lewat *Tiered Confidence Gate*, dan menjaga forum bebas dari komentar penghakiman massa.
- **Act 3 — Mengaudit Reaksi Pemerintah (*AI Audit & SLA Scorecard*):**
  Simulasi OPD membalas dengan kalimat template normatif di Internal View. AI Audit langsung menandai balasan tersebut sebagai *"Respon Normatif (Belum Substantif)"* sehingga SLA tetap berjalan hingga OPD melampirkan rencana aksi/bukti penyelesaian — serta menampilkan papan skor transparansi antar-instansi di tampilan publik.

---

## 5. Agenda Keputusan Teknis Berikutnya (Tahap Implementasi)

Aspek implementasi teknis sengaja dipisahkan agar matang setelah konsep dan tata kelola terkunci. Poin yang perlu diputuskan pada tahap berikutnya:
1. **Strategi Data Ingestion (MVP Hackathon):** Pemilihan mekanisme pengambilan data X, IG, dan FB (kombinasi adapter resmi/scraping terbatas + dataset simulasi terkurasi + fitur input tautan manual untuk live demo).
2. **Arsitektur Pipeline AI:** Desain model/prompt untuk ekstraksi multi-komentar (`Post + Comments`), *PII Redaction*, deteksi repost/tanggal, deduplikasi klaster laporan, dan *AI Reaction Quality Audit*.
3. **Tech Stack & Infrastruktur Forum:** Pemilihan stack Frontend (Public Board & Internal OPD Dashboard), Backend API, Database + Vector/Geo search untuk wilayah pilot, serta background worker untuk SLA Clock & Auto-Escalation.
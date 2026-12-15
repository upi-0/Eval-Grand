# Kunci Jawaban Q&A Juri Hackathon — Eval Grand

> Cheat sheet jawaban siap pakai untuk menghadapi pertanyaan juri hackathon berdasarkan arsitektur dan konsep aktual **Eval Grand**.

---

## 1. Produk, Masalah & Diferensiasi

### Q1: Kan sudah ada SP4N-LAPOR!, JAKI, atau kanal resmi Pemda. Apa bedanya Eval Grand?
**Jawaban:**
Kanal resmi bersifat **pasif (*pull*)**—warga harus datang, mengisi form panjang, dan verifikasi identitas, sehingga warga lebih memilih mengeluh di medsos (*"No Viral No Justice"*). Eval Grand bersifat **proaktif (*push*)**: kami menjemput keluhan langsung dari media sosial, memvalidasinya dengan AI, meredaksi PII, lalu mengaudit kecepatan & substansi balasan instansi secara transparan. Kami bukan menggantikan kanal formal, melainkan menjembatani celah antara media sosial dan birokrasi.

### Q2: Bagaimana cara konkret kalian memutus *"No Viral No Justice"*?
**Jawaban:**
Di tahap **Second Validate (Pilar 2B)**, metrik viralitas (`like_count`, *views*, *retweet*) **sengaja tidak dimasukkan** ke input perhitungan `priority_score`. Skor prioritas murni dihitung oleh Decision Model (`Jev 1.14`) dari rumus **`0.65 × urgency_impact + 0.35 × evidence_completeness`** (risiko keselamatan jiwa, dampak publik, kelengkapan bukti, dan klastering laporan unik). Jadi laporan warga dengan 2 *likes* tentang jembatan roboh tetap naik ke prioritas atas.

### Q3: Bukannya menerbitkan keluhan medsos ke forum publik malah memicu *"Trial by Social Media"* baru?
**Jawaban:**
Kami mencegahnya dengan **3 lapis pengaman**:
1. **Tiered Confidence Gate:** Tidak semua postingan langsung terbit. Kasus **Sensitif/Hukum** atau confidence `medium` wajib ditahan untuk **Verifikator Independen**; yang minim bukti masuk antrean anonim *"Butuh Bukti Tambahan"*.
2. **PII Redaction:** Identitas pelapor, nama pribadi, nomor telepon, dan identitas terduga pelaku disamarkan sebelum terbit.
3. **Moderated Evidence-Only:** Forum publik **tidak punya kolom komentar bebas**. Warga hanya bisa melakukan dua aksi terstruktur: **Tambah Bukti** (tetap lewat pipeline AI) dan **Sanggah Penyelesaian**.

---

## 2. Arsitektur AI & Anti-Halusinasi

### Q4: Kenapa validasi AI dipecah jadi 2 tahap (`First Validate` & `Second Validate`), bukan langsung pakai 1 LLM?
**Jawaban:**
Demi **efisiensi biaya, latensi, dan bandwidth**. Media sosial penuh *noise* (iklan, meme, selfie).
- **Tahap 2A (`First Validate`)** bertindak sebagai *fast filter* (~100–350 ms) yang hanya memeriksa `caption` + `thumbnail`. Jika ditolak, proses berhenti di sini—kami **tidak membuang resource** untuk download video, ekstrak frame, OCR, atau menjalankan agent berat.
- **Tahap 2B (`Second Validate`)** hanya memproses postingan yang lolos 2A dan sudah diperkaya di `Fulfill` (komentar + 3 frame + OCR).

### Q5: Kenapa pakai Decision Model (`Jev 1.14`) untuk klasifikasi & scoring, bukan Generative LLM biasa (GPT/Gemini)?
**Jawaban:**
Generative LLM rentan halusinasi teks, *format/JSON parsing error*, dan skor kepercayaan verbalnya tidak terkalibrasi. **Jev 1.14** adalah *non-generative discriminative model* ("System One") yang langsung mengeluarkan tipe terstruktur (`noul`, `choice`, `score`) dengan **probabilitas terkalibrasi (`0.0–1.0`)**, zero prose hallucination, dan latensi rendah.

Kami menggabungkannya secara **hybrid** di 2B: **OSINT Harness (`agy`)** untuk penalaran mendalam (fusi komentar, OCR, redaksi PII, kronologi) + **Jev 1.14** untuk keputusan & skor prioritas yang deterministik.

### Q6: Bagaimana kalau caption warga tidak lengkap (misal cuma tulis *"parah banget ini"*), atau ternyata repost video lama / sarkasme?
**Jawaban:**
Di tahap **Crawler Fulfill (Pilar 1B)**, sistem mengambil hingga **50 komentar** (tempat warga biasanya menyebut nama jalan/kecamatan), mengekstrak **maksimal 3 frame** (thumbnail + 2 timestamp acak video via `ffmpeg`), dan menjalankan **OCR** pada setiap frame. Di **2B**, OSINT Harness menyilangkan caption + komentar + OCR + sumber web untuk mengecek `is_genuine_complaint` (anti-sarkasme/opini) dan `is_recent_incident` (anti-repost lama). Jika gagal, langsung `reject`.

---

## 3. Arsitektur Sistem, Scraping & Reliabilitas

### Q7: Kenapa pakai arsitektur microservices dengan RabbitMQ, Browser terpisah, dan BlockObject?
**Jawaban:**
Karena tiap tahap punya karakteristik beban yang berbeda:
- **Browser (`Selenium`)** berat di RAM/CPU sehingga bisa di-scale independen (mis. 3 replika di `compose.yml`).
- **Crawler (`gather`, `scrape`, `fulfill`)** dipisah per route key agar tugas berat seperti `yt-dlp`/`ffmpeg`/OCR di `fulfill` tidak memblokir antrean `gather`/`scrape`.
- **BlockObject (HF Buckets)** dipakai untuk menyimpan payload besar (HTML mentah, thumbnail, frame video) sehingga pesan di RabbitMQ tetap ringan (hanya mengirim *object key*).
- **Reliabilitas:** Semua consumer memakai manual `ACK/NACK` (`prefetch_count=1`). Jika API AI atau upload BlockObject mengalami *transient error*, pesan di-`NACK` dengan `requeue=True` sehingga data tidak hilang. Selain itu ada deduplikasi URL di SQLite agar tidak terjadi pemrosesan ganda.

### Q8: Bagaimana mengatasi blokir anti-bot / TLS fingerprinting saat crawling medsos?
**Jawaban:**
Kami membangun forward proxy khusus berbasis Nim (**`nimper-proxy`** dengan `libcurl-impersonate`) yang meniru TLS/HTTP2/HTTP3 fingerprint browser asli (mis. `chrome152`), dipadukan dengan `stealth.js` dan simulasi scroll di `services/browser`. Untuk kebutuhan demo/skala produksi, arsitektur ini juga siap digabungkan dengan adapter API resmi atau input tautan manual.

---

## 4. Tata Kelola (Governance), Hukum & Adopsi

### Q9: Kalau Pemda/OPD tidak suka ada laporan negatif, bukannya mereka bisa menghapus atau mengabaikannya?
**Jawaban:**
**Tidak bisa.** Eval Grand dirancang dijalankan oleh **Operator Independen** (Civic Tech / Ombudsman / Kampus / NGO). Pemda hanya berstatus *OPD Responder* di Internal View—mereka **tidak punya hak hapus atau tahan laporan**. Setiap keputusan moderasi tercatat di **Immutable Audit Log**. Jika OPD mengabaikan laporan, **Public SLA Clock** otomatis mengubah status menjadi `Overdue / Unanswered`, memicu *Auto-Escalation*, dan tampil di **Scorecard Akuntabilitas Publik**.

### Q10: Bagaimana kalau OPD "akal-akalan" membalas template (*"Terima kasih, sedang kami koordinasikan"*) biar timer SLA berhenti?
**Jawaban:**
Di Pilar 4 (**AI Reaction Quality Audit**), setiap balasan OPD diaudit substansinya oleh AI. Balasan normatif/template ditandai sebagai **`Respon Normatif — Butuh Rencana Aksi`** sehingga timer SLA tetap berjalan sampai OPD mencantumkan tindakan nyata, jadwal, atau PIC. Untuk menutup tiket jadi `Selesai`, OPD wajib melampirkan **Proof-of-Action** (foto perbaikan/berita acara) yang masih bisa disanggah warga lewat tombol **Sanggah Penyelesaian**.

### Q11: Untuk kasus pelanggaran aparat / hukum, apakah tidak melanggar asas praduga tak bersalah (*due process of law*)?
**Jawaban:**
Tidak, karena kami menerapkan ***Due Process Exception***:
1. Semua kasus `sensitive_legal` **tidak pernah auto-publish**—wajib lolos **Verifikator Independen** dan redaksi PII ketat.
2. Instansi hukum (APH) **tidak diwajibkan membuka materi penyidikan** ke publik; cukup menampilkan status prosedural terverifikasi (mis. *"Dalam Penyelidikan — No. Reg X"*).

### Q12: Kenapa mulai dari *Single-Pilot Region* (1 Kota/Kabupaten) dulu, bukan langsung nasional?
**Jawaban:**
Akurasi validasi `Location` (kecamatan, kelurahan, nama jalan) dan ketepatan *routing* kewenangan OPD/Polres sangat bergantung pada direktori lokal. Memulai dari 1 wilayah pilot membuat akurasi tinggi, *feedback loop* dengan Pemda/NGO lokal cepat, dan mudah direplikasi ke daerah lain cukup dengan mengganti konfigurasi `AI_PILOT_REGION` dan direktori OPD.

---

## Tips Cepat Saat Menjawab Juri

- **Tunjukkan angka & mekanisme nyata dari kode:** sebutkan `Jev 1.14`, formula `0.65 urgency + 0.35 evidence`, batas `max 3 frames + OCR + 50 comments`, dan `Tiered Confidence Gate`.
- **Transparan soal ruang lingkup MVP:** kalau ditanya bagian yang belum full production (mis. `services/core` atau `apps/web`), tekankan bahwa di MVP Hackathon fokus pembuktian utama ada di **end-to-end ingestion → AI 2-stage validation & guardrails pipeline** (sudah berjalan penuh lewat RabbitMQ), sementara kontrak payload ke Core (`CoreReportPayload`) sudah terstandardisasi dan siap disambungkan.

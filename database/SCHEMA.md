DAVDESIGN AI OFFICE V2 — DATABASE SCHEMA

1. Tujuan

Dokumen ini menjadi pedoman struktur database DAVDESIGN AI OFFICE V2.

Database menggunakan Supabase sebagai penyimpanan data utama.

Alamat Supabase:
https://tnnznebsdlgqgzwwxiwj.supabase.co/

2. Prinsip Database

1. Data pemilik tidak boleh dihapus tanpa izin.
2. ID karakter harus permanen.
3. Data karakter harus kompatibel dengan Bank Karakter versi 1.
4. File Fossil karakter harus dapat diunggah dan dikelola.
5. Gambar latar harus mempertahankan file asli.
6. Produksi video menggunakan standar 16:9.
7. Naskah asli harus dipertahankan.
8. Revisi harus memiliki riwayat.
9. Data produksi harus terhubung dengan karakter dan latar yang digunakan.
10. Semua perubahan penting harus dapat ditelusuri.

3. Tabel Database

A. employees

Menyimpan data karyawan dan jabatan AI.

Kolom:

* id
* employee_code
* name
* position
* department
* responsibilities
* status
* created_at

B. departments

Menyimpan delapan divisi perusahaan.

Kolom:

* id
* department_code
* department_name
* description
* status

C. characters

Bank Karakter.

Kolom:

* id
* character_code
* character_name
* fossil_file_path
* visual_identity
* body_description
* clothing
* colors
* personality
* voice_id
* voice_file_path
* original_data
* created_at
* updated_at

Ketentuan:

* Format ID karakter mengikuti sistem versi 1.
* File Fossil asli tidak boleh diubah.
* Voice ID harus unik.
* Perubahan identitas memerlukan persetujuan pemilik.

D. backgrounds

Bank Latar.

Kolom:

* id
* background_code
* background_name
* original_file_path
* original_width
* original_height
* description
* created_at

Ketentuan:

* File gambar asli harus dipertahankan.
* Tidak boleh memaksa gambar menjadi 9:16.
* Resolusi dan rasio asli harus dicatat.
* Hasil produksi menggunakan komposisi 16:9 tanpa merusak file sumber.

E. production_projects

Menyimpan proyek animasi.

Kolom:

* id
* project_code
* project_title
* original_script
* production_status
* video_ratio
* video_resolution
* created_at
* updated_at

F. production_episodes

Menyimpan episode.

Kolom:

* id
* project_id
* episode_number
* episode_title
* original_script
* production_status
* final_video_path
* created_at

G. production_scenes

Menyimpan adegan hasil pemecahan naskah.

Kolom:

* id
* episode_id
* scene_number
* original_dialogue
* character_references
* background_reference
* storyboard_data
* camera_direction
* movement_data
* scene_status

H. production_assignments

Menyimpan pembagian pekerjaan David kepada karyawan AI.

Kolom:

* id
* project_id
* episode_id
* employee_id
* task_name
* task_description
* task_status
* created_at

I. production_revisions

Menyimpan permintaan revisi pemilik.

Kolom:

* id
* episode_id
* scene_id
* revision_instruction
* revision_status
* created_at
* completed_at

J. production_assets

Menyimpan hasil produksi.

Kolom:

* id
* episode_id
* asset_type
* file_path
* original_file_path
* asset_status
* created_at

K. api_integrations

Menyimpan informasi penyedia layanan dan status pengujian, bukan nilai Secret.

Kolom:

* id
* provider_name
* secret_name
* integration_status
* last_tested_at
* test_message

Dilarang menyimpan nilai API key di tabel ini.

4. Hubungan Data

* Satu proyek dapat memiliki banyak episode.
* Satu episode dapat memiliki banyak adegan.
* Satu adegan dapat menggunakan banyak karakter.
* Satu adegan menggunakan latar yang sesuai.
* Satu episode dapat memiliki banyak pekerjaan.
* Satu episode dapat memiliki banyak revisi.
* Satu episode dapat memiliki banyak file hasil produksi.

5. Penyimpanan File

Supabase Storage digunakan untuk file:

* Fossil karakter.
* Gambar Bank Latar.
* Referensi visual.
* Audio karakter.
* Storyboard.
* Hasil animasi.
* Video final.

File asli harus dipisahkan dari file hasil olahan.

6. Standar Video

Rasio standar:
16:9

Resolusi:

* 1280 × 720
* 1920 × 1080
* Resolusi lebih tinggi jika didukung.

Tidak menjadikan 9:16 sebagai standar produksi.

7. Keamanan

* Secret hanya disimpan di Cloudflare Worker Secrets.
* Supabase Service Role Key tidak boleh ditampilkan di browser.
* Akses database harus menggunakan aturan keamanan RLS.
* File dan data pemilik harus dilindungi.
* Tidak boleh menghapus data produksi tanpa persetujuan.

8. Catatan Implementasi

Dokumen ini adalah rancangan struktur.

Jangan menjalankan SQL atau membuat tabel sebelum:

1. Struktur Bank Karakter versi 1 diperiksa.
2. Format file Fossil karakter diverifikasi.
3. Struktur Bank Latar disepakati.
4. Relasi database diperiksa.
5. Kebijakan akses dan penyimpanan disiapkan.

Implementasi harus dilakukan bertahap dan diuji sebelum digunakan.

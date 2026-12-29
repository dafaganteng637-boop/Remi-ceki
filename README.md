# Remi Ceki multiplayer (2-4 pemain)

## Deploy
1. Buat repository baru di GitHub, lalu unggah isi folder ini (index.html, package.json, folder api).
2. Di vercel.com pilih Add New > Project, impor repository tersebut, lalu Deploy.
3. Di project Vercel, buka Storage / Marketplace, tambahkan Upstash Redis, hubungkan ke project.
4. Redeploy. Selesai.

## Aturan
Nilai joker: A = 500, J/Q/K = 100, angka = 50. Pemenang mendapat nilai itu untuk tiap joker di tangannya.
Membuang joker didenda sebesar nilai itu. Skor terkumpul selama room masih sama.
Tiap ronde 1 kartu acak dibuka: semua kartu berangka sama menjadi joker (pengganti kartu apa saja).
7 kartu per pemain. Tiap giliran ambil 1 (dek atau buangan), lalu buang 1.
Menang jika 7 kartu sisa semuanya membentuk seri (3+ berurutan, jenis sama)
atau kembar (3-4 angka sama). As bisa di bawah (A-2-3) atau di atas (Q-K-A).

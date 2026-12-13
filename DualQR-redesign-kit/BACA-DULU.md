# Kit redesign DualQR

Isi:
- PROMPT-redesign-dualqr.md : paste isinya ke GitHub Copilot Chat (mode Agent)
- public/assets/logo-uhamka.png : logo FTII UHAMKA (sudah dipotong rapi)
- public/assets/team/ : taruh wildan.jpg dan dinianti.jpg di sini

Langkah:
1. Ekstrak DualQR-Apps-main, buat branch: git checkout -b redesign-ui
2. Salin folder public/ dari kit ini ke root proyek (gabungkan dengan public/ yang sudah ada)
3. Buka di VS Code, paste prompt ke Copilot Chat
4. npm install, lalu npm run dev (localhost:3000), coba semua alurnya
5. Cek: git diff --stat src/lib  (harus kosong)
6. git push branch itu, lalu buat Pull Request ke repo teman

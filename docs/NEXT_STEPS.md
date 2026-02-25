# Sonraki Adımlar (Proje Planlama)

Bu belge, vru/worktree ile hizalama (1A) tamamlandıktan sonra projeye **yavaş yavaş** eklenebilecek işleri listeler. Öncelik sırasına göre planlayabilirsiniz.

---

## 1. Testler

| Öncelik | İş | Açıklama |
|--------|-----|----------|
| Orta | **Entegrasyon testleri (testnet)** | Gerçek RPC ile 1–2 swap ve/veya launchToken senaryosu (testnet). `.env` ile key’ler; CI’da skip veya optional. |
| Düşük | **Hata senaryoları testleri** | Mevcut `errors.test.ts` / `agentKitError.test.ts` / `contract-errors.test.ts` ile swap invalid address, mainnet guard vb. kapsamını genişletmek. |

**Not:** Testnet testleri için `STELLAR_PUBLIC_KEY`, `STELLAR_PRIVATE_KEY` (ve gerekirse issuer/distributor) gerekir; CI’da bu env’ler yoksa testi atlayacak şekilde yazılabilir.

---

## 2. CI / Otomasyon

| Öncelik | İş | Açıklama |
|--------|-----|----------|
| Yüksek | **GitHub Actions workflow** | `pnpm install` → `pnpm run build` → unit/error testleri (`node dist/tests/errors.test.js` vb.). Push/PR’da çalışsın. |
| Düşük | **Docs generate adımı** | CI’da `pnpm run docs:generate` (veya `docs`) çalıştırıp `docs/api-reference/` (veya `docs/api/`) artifact olarak saklamak veya branch’e commit etmek. |

---

## 3. Dokümantasyon

| Öncelik | İş | Açıklama |
|--------|-----|----------|
| Yüksek | **README güncellemesi** | Ana README’ye kısa bölümler: Error handling (AgentKitError, `isAgentKitError`, `e.code`), Token issuance (`launchToken`), API docs linki (`docs/api.md`, `pnpm run docs:generate`). |
| Orta | **Error contract** | `docs/errors.md` veya `docs/api.md` içinde “Hangi metod hangi AgentKitErrorCode’ları atar?” tablosu (zaten kısmen var; güncelleme). |

---

## 4. Özellik / Güvenlik (İsteğe bağlı)

| Öncelik | İş | Açıklama |
|--------|-----|----------|
| Düşük | **launchToken: issuer lock** | `issuerLock: true` ile issuer’da auth required / revocable (SetOptions) akışı. |
| Düşük | **Mainnet token issuance env** | Zaten `allowMainnetTokenIssuance` + `ALLOW_MAINNET_TOKEN_ISSUANCE` varsa sadece dokümante etmek. |

---

## 5. Sıra Önerisi

1. **Önce:** CI (build + mevcut testler) — proje her PR’da kırılmıyor mu görülür.
2. **Sonra:** README (error handling + launchToken + docs link).
3. **İsteğe bağlı:** Testnet entegrasyon testi, docs generate CI’da, error contract tablosu, issuer lock.

Bu listeyi issue’lara bölüp tek tek PR açarak yavaş yavaş ilerleyebilirsiniz.

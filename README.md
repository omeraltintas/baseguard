# BaseGuard

**Hangi container imajı gerçekten riskli?** BaseGuard, bir repodaki Docker imajlarını tarar; destek dışı kalmış (EOL) base imajları, silinmiş tag'leri ve yıllardır güncellenmemiş imajları bulur. Cevabı "300 satır CVE" olarak değil, **gerekçeli ve düzeltme öneren** birkaç satır olarak verir.

**Canlı demo:** [omeraltintas.github.io/baseguard](https://omeraltintas.github.io/baseguard/)

```
HIGH      nginx:1.21-alpine   Dockerfile:12 (final)  nginx 1.21 desteği 2022-06-21 tarihinde bitti (1631 gün önce).
          ↳ düzeltme: nginx:1.31-alpine
MEDIUM    node:16-alpine      Dockerfile:5 (build)   node 16 desteği 2023-09-11 tarihinde bitti (1184 gün önce).
          ↳ düzeltme: node:26-alpine
```

> Bu proje bir CVE tarayıcısı değil. Zafiyetleri zaten OSV, NVD, Trivy gibi araçlar buluyor. Eksik olan, bulunanların **önceliklendirilmesi** ve **düzeltmeye dönüşmesi**. BaseGuard o karar katmanına odaklanır.

## Neden

Bir ekip Trivy çalıştırıyor, 300 bulgu alıyor, bakmayı bırakıyor. Aynı repoda iki yıl önce yazılmış `node:16-alpine` duruyor ve kimse fark etmiyor. Sorun bilgi eksikliği değil, **sinyal/gürültü oranı**.

BaseGuard üç soruyu yanıtlar:

1. Bu imaj hâlâ destekleniyor mu?
2. Kullandığım tag gerçekten var mı, ne kadar eski?
3. Destek bitmişse hangi sürüme geçmeliyim?

## Özellikler (v0.2)

- Çok aşamalı Dockerfile'ları, `ARG` değişkenlerini, `--platform` ve `AS` alias'larını doğru okur.
- Docker Hub'dan tag'in gerçekten var olup olmadığını ve son güncellenme tarihini çeker.
- [endoflife.date](https://endoflife.date) üzerinden sürümün destek durumunu ve önerilen hedef sürümü bulur.
- Build aşamasındaki imajları runtime imajlarından ayırır; riski buna göre bir kademe düşürür.
- `.baseguard.yaml` ile eşik ve **son kullanma tarihli** istisna yönetimi.
- **Baseline/diff modu:** mevcut borcu görünür tutar, yalnızca yeni veya kötüleşen risklerde CI kapısını kapatır.
- Çıktı: tablo, JSON, SARIF 2.1.0 (GitHub Code Scanning).
- CI kapısı: `--fail-on high` ile pipeline'ı kırar; `--fail-on-new high` yalnızca regresyonları yakalar.
- Statik dashboard: risk dağılımı, bulgu kartları, destek bitişleri, baseline rozetleri ve JSON yükleme.
- Ağ ve zaman enjekte edilebilir olduğu için testler tamamen deterministik.

## Hızlı başlangıç

```bash
pnpm install
pnpm baseguard scan examples/acme-api
```

Dashboard:

```bash
pnpm web:dev      # http://localhost:3000
pnpm web:build    # apps/web/out (statik export)
```

Her `main` push'unda `.github/workflows/pages.yml` statik çıktıyı GitHub Pages'e deploy eder.

![BaseGuard dashboard](docs/dashboard.png)

Demo verisi gömülü gelir; kendi taramanı görmek için `--out` ile JSON üretip sayfaya sürükle:

```bash
pnpm baseguard scan . --out rapor.json
```

Gerçek API'lere çıkmadan çalıştırmak için testlere bakın:

```bash
pnpm test        # 31 test, ağ erişimi yok
pnpm typecheck   # tsc --noEmit
pnpm build       # apps/cli/dist/index.cjs (tek dosya CLI)
```

Tek dosya CLI:

```bash
node apps/cli/dist/index.cjs scan . --fail-on high
node apps/cli/dist/index.cjs scan . --json
node apps/cli/dist/index.cjs scan . --baseline previous.json --fail-on-new high
node apps/cli/dist/index.cjs scan . --sarif baseguard.sarif
```

Örnek politika (`.baseguard.yaml`):

```yaml
fail_on: high

ignore:
  - image: python:3.8-slim
    reason: "İşçi servisi Q2'de kaldırılacak, geçiş planı #142"
    expires: 2027-06-30
```

Süresi geçen bir istisna sessizce kaybolmaz: yeni bir `policy` bulgusu olarak geri döner. Böylece "sonsuza kadar sustur" alışkanlığı engellenir.

### Baseline: kontrollü benimseme

Eski bir repoda ilk tarama onlarca bulgu döndürebilir. Hepsini düzeltmeden CI'ı açmak aracın kapatılmasına yol açar. Baseline modu mevcut borcu görünür tutar, ama yalnızca **yeni veya kötüleşen** risklerde kapıyı kapatır:

```bash
# İlk çalıştırma: mevcut durumu dondur
baseguard scan . --out baseguard-baseline.json --fail-on critical

# Sonraki taramalar: yalnızca regresyonları geçit yap
baseguard scan . --baseline baseguard-baseline.json --fail-on-new high
```

```text
Baseline 2026-12-09 · yeni 1 · kötüleşen 0 · iyileşen 0 · çözülen 2 · değişmeyen 4 · bastırılan 1
YENİ  HIGH  node:14-alpine  analytics/Dockerfile:1 (final)  node 14 desteği 2023-04-30 tarihinde bitti.
```

Bulgular satır numarasıyla değil sabit kimlikle eşleştirilir; Dockerfile içinde satırlar kaydığında baseline bozulmaz. Politika ile bastırılan bulgu "çözüldü" sayılmaz, ayrı raporlanır. Ayrıntılar ve CI artefakt akışı: [`docs/baseline.md`](docs/baseline.md).

## Nasıl çalışır

```
baseguard scan .
  │
  ├─ Keşif      Dockerfile'lar (node_modules, .git vb. atlanır)
  ├─ Parse      FROM / ARG / çok aşamalı build / alias zinciri
  ├─ Çözümle    Docker Hub tag endpoint → var mı, digest, son güncelleme
  ├─ Bilgi      endoflife.date → destek durumu, önerilen sürüm
  └─ Karar      risk kademesi + gerekçeler + düzeltme önerisi
                → tablo / JSON / SARIF / CI exit code
```

### Risk modeli

| Kademe | Kural |
|---|---|
| `critical` | Aktif sömürülen bir CVE ile birlikte EOL imaj (v0.2: KEV entegrasyonu) |
| `high` | EOL imaj, bulunamayan tag, 4+ yıldır güncellenmemiş imaj |
| `medium` | 90 gün içinde EOL, 2+ yıldır güncellenmemiş imaj |
| `low` | Çözümlenemeyen `ARG`, düşürülmüş build-stage riski |

Her bulgu bir **gerekçe listesi** taşır. Kullanıcı neden uyarı aldığını görürse, yanlışsa tek satırla susturur, doğruysa ciddiye alır.

### Tasarım kararları

- **Tag listesinin ilk 100'üne bakılmaz.** Popüler bir imajın son 100 tag'i eski bir tag'in varlığı hakkında hiçbir şey söylemez. Hem varlık kontrolü hem de önerilen hedefin doğrulaması doğrudan tag endpoint'i ile yapılır.
- **Ağ kaynakları arayüz arkasında.** `TagSource` ve `EolSource` enjekte edilir; testler sahte kaynakla çalışır. Yarın GitLab registry veya KEV eklemek yeni bir adapter demek.
- **Bulgu kimliği satır numarasından bağımsız.** `image-risk:node:16-alpine:runtime` gibi sabit bir kimlik, kod taşındığında istisnaların bozulmasını engeller.
- **Build stage riski düşürülür, yok sayılmaz.** `node:16` sadece build'de kullanılıyorsa risk bir kademe düşer ve gerekçede bu yazar. Sıfırlanmaz, çünkü tedarik zinciri hâlâ etkilenir.
- **Bilgi yoksa not düşülür.** endoflife.date kapsamında olmayan bir ürün sessizce "temiz" sayılmaz; çıktının `notes` bölümünde görünür.

## Gerçek dünya taramaları

Aynı gün, canlı Docker Hub + endoflife.date verisiyle tanınmış repolar tarandı (2026-12-08):

| Repo | Dockerfile | Aktif bulgu | Ne çıktı |
|---|---:|---:|---|
| [`dockersamples/example-voting-app`](https://github.com/dockersamples/example-voting-app) | 5 | 3 high | `node:8.9-slim`, `node:18-slim`, `python:3.9-slim` |
| [`docker/awesome-compose`](https://github.com/docker/awesome-compose) | 35 | 0 | Temiz; sürümsüz alias'lar not olarak kaldı |
| [`dockersamples/atsea-sample-shop-app`](https://github.com/dockersamples/atsea-sample-shop-app) | 9 | 4 high | Docker Hub'dan silinmiş `java:8` ve `microsoft/*` tag'leri |

```text
HIGH  node:8.9-slim    result/tests/Dockerfile:1  node 8 desteği 2019-12-31 tarihinde bitti (2534 gün önce).
      ↳ düzeltme: node:26-slim
HIGH  node:18-slim     result/Dockerfile:1        node 18 desteği 2025-04-30 tarihinde bitti (587 gün önce).
      ↳ düzeltme: node:26-slim
HIGH  python:3.9-slim  seed-data/Dockerfile:1     python 3.9 desteği 2025-10-31 tarihinde bitti (403 gün önce).
      ↳ düzeltme: python:3.15-slim
```

`awesome-compose` taraması sırasında `FROM scratch` için gerçek bir yanlış pozitif bulundu: `scratch` Docker'ın boş taban imajıdır, Docker Hub'da aranmaz. Kural düzeltildi ve regresyon testi eklendi.

Tam çıktılar, yöntem ve ham JSON: [`docs/real-world-scans.md`](docs/real-world-scans.md).

## GitHub Action

```yaml
name: baseguard

on: [pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: omeraltintas/baseguard@main
        with:
          path: .
          fail-on: high
          sarif-file: baseguard.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: baseguard.sarif
```

## Kapsam dışı (bilinçli)

- Kendi CVE eşleştirme motorunu yazmak. OSV/NVD kullanılacak.
- Runtime tarama. Sadece statik analiz.
- Docker Hub dışındaki registry'ler (v0.1'de atlanır ve not düşülür).
- Otomatik merge. İnsan onayı olmadan hiçbir şey birleşmez.

## Yol haritası

- [x] **v0.1** CLI: Dockerfile parse, Docker Hub + EOL, risk modeli, politika, JSON/SARIF
- [x] **v0.2** Baseline/diff: yeni, kötüleşen, iyileşen, çözülen ve bastırılan ayrımı; yalnızca regresyon kapısı
- [ ] **v0.3** GitHub Action: PR'larda SARIF yorumu, KEV/EPSS ile CVE önceliklendirme, `package-lock.json` taraması
- [ ] **v0.4** Düzeltme PR'ı: base imaj bump + idempotent branch/PR yönetimi
- [x] **v0.5** Dashboard: statik demo, risk dağılımı, destek bitişleri, baseline rozetleri, JSON yükleme
- [ ] **v1.0** Terraform + K8s deploy, Prometheus/Grafana, public status page

## Repo yapısı

```
baseguard/
├─ packages/core/          # parser, risk motoru, politika, kaynak adapter'ları
│  ├─ src/
│  └─ test/                # node:test, ağ erişimi yok
├─ apps/cli/               # ince CLI kabuğu + tek dosya build
├─ apps/web/               # Next.js statik dashboard (demo + JSON yükleme)
├─ docs/                   # dashboard görüntüsü, baseline rehberi, gerçek tarama çıktıları
├─ examples/acme-api/      # gerçek API'lerle çalışan örnek senaryo
├─ action.yml              # composite GitHub Action
└─ .github/workflows/ci.yml
```

## Geliştirme

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm baseguard scan examples/acme-api --no-color
```

Gereksinimler: Node.js >= 20, pnpm >= 10.

## Lisans

MIT

# Gerçek dünya taramaları

Bu dosya, BaseGuard'ın yalnızca kendi örnek klasöründe değil, tanınmış açık kaynak repolarda ne ürettiğini gösterir.

- **Tarama tarihi:** 2026-12-08
- **Araç:** BaseGuard v0.1, canlı Docker Hub ve endoflife.date verisi
- **Yöntem:** `git clone --depth 1` + `baseguard scan <repo> --json`
- **Ham çıktılar:** [`docs/scans/`](./scans/)

> Bulgu sayıları tarama anındaki tag ve EOL verisine bağlıdır. Docker Hub'dan bir tag silinirse veya endoflife.date yeni bir döngü yayınlarsa sonuç değişir. Bu yüzden her rapor `scannedAt` alanını taşır.

## Özet

| Repo | Yıldız | Son push | Dockerfile | Aktif bulgu |
|---|---:|---|---:|---:|
| [`dockersamples/example-voting-app`](https://github.com/dockersamples/example-voting-app) | 5.9k | 2024-10-10 | 5 | **3 high** |
| [`docker/awesome-compose`](https://github.com/docker/awesome-compose) | 46.8k | 2026-12-05 | 35 | 0 |
| [`dockersamples/atsea-sample-shop-app`](https://github.com/dockersamples/atsea-sample-shop-app) | 723 | 2018 (arşiv) | 9 | **4 high** |

## 1. example-voting-app — resmi Docker örneği

Docker'ın kendi eğitim repolarından biri, 2024'te son güncellenmiş ve hâlâ `node:8.9-slim` taşıyor.

| Risk | İmaj | Konum | Gerekçe | Öneri |
|---|---|---|---|---|
| `high` | `node:8.9-slim` | `result/tests/Dockerfile:1` | node 8 desteği 2019-12-31'de bitti (2534 gün önce) | `node:26-slim` |
| `high` | `node:18-slim` | `result/Dockerfile:1` | node 18 desteği 2025-04-30'da bitti (587 gün önce) | `node:26-slim` |
| `high` | `python:3.9-slim` | `seed-data/Dockerfile:1` | python 3.9 desteği 2025-10-31'de bitti (403 gün önce) | `python:3.15-slim` |

```text
BaseGuard container image risk report
5 Dockerfile · 6 imaj · 3 bulgu

HIGH      node:8.9-slim       result/tests/Dockerfile:1 (final)  node 8 desteği 2019-12-31 tarihinde bitti (2534 gün önce).
          ↳ düzeltme: node:26-slim
HIGH      node:18-slim        result/Dockerfile:1 (final)        node 18 desteği 2025-04-30 tarihinde bitti (587 gün önce).
          ↳ düzeltme: node:26-slim
HIGH      python:3.9-slim     seed-data/Dockerfile:1 (final)     python 3.9 desteği 2025-10-31 tarihinde bitti (403 gün önce).
          ↳ düzeltme: python:3.15-slim

Notlar:
  - Docker Hub dışındaki registry atlandı: mcr.microsoft.com/dotnet/runtime
  - Docker Hub dışındaki registry atlandı: mcr.microsoft.com/dotnet/sdk
```

Ham JSON: [`example-voting-app.json`](./scans/example-voting-app.json)

## 2. awesome-compose — 35 Dockerfile, 0 bulgu

46.8k yıldızlı, üç gün önce güncellenmiş repo. 35 Dockerfile ve 18 benzersiz imaj tarandı; eşik üstü bulgu çıkmadı.

```text
BaseGuard container image risk report
35 Dockerfile · 18 imaj · 0 bulgu

Temiz. Değerlendirilen imajlarda eşik üstü risk yok.

Notlar:
  - Docker Hub dışındaki registry atlandı: mcr.microsoft.com/dotnet/aspnet
  - Docker Hub dışındaki registry atlandı: mcr.microsoft.com/dotnet/sdk
  - Tag'den sürüm çıkarılamadı: library/debian:trixie-slim
  - Tag'den sürüm çıkarılamadı: library/nginx:alpine
  - Tag'den sürüm çıkarılamadı: library/node:lts-slim
  - `scratch` özel boş imaj olduğu için atlandı.
```

Bu tarama iki şeyi kanıtladı:

1. **Gürültü üretmiyor.** Güncel bir repoda 35 Dockerfile'a rağmen yalnızca gerçek riskler raporlanıyor; sürümü tag'den çıkarılamayan alias'lar (`node:lts-slim`, `nginx:alpine`) bulguya dönüşmüyor, not olarak kalıyor.
2. **Gerçek bir yanlış pozitif yakalandı.** İlk taramada `FROM scratch` "Docker Hub'da bulunamadı" diye `high` risk alıyordu. `scratch` Docker'ın boş taban imajıdır; registry'de aranmaz. Kural düzeltildi ve regresyon testi eklendi.

Ham JSON: [`awesome-compose.json`](./scans/awesome-compose.json)

## 3. atsea-sample-shop-app — silinmiş tag'ler

2018'den beri arşivlenmiş örnek uygulama. Burada EOL tarihinden önce başka bir sorun görünür: **tag'ler artık Docker Hub'da yok.**

| Risk | İmaj | Konum |
|---|---|---|
| `high` | `java:8-jdk-alpine` | `app/Dockerfile:14` |
| `high` | `microsoft/aspnet:windowsservercore-10.0.14393.953` | `windows/docker/api/Dockerfile:2` |
| `high` | `microsoft/mssql-server-windows-express:2016-sp1-windowsservercore-10.0.14393.693` | `windows/docker/database/Dockerfile:2` |
| `high` | `microsoft/windowsservercore:10.0.14393.953` | `windows/docker/api/Dockerfile.builder:2` |

```text
BaseGuard container image risk report
9 Dockerfile · 10 imaj · 4 bulgu

HIGH      java:8-jdk-alpine                   app/Dockerfile:14 (final)               Docker Hub'da `library/java:8-jdk-alpine` tag'i bulunamadı.
HIGH      microsoft/aspnet:windowsservercor…  windows/docker/api/Dockerfile:2 (final)  Docker Hub'da `microsoft/aspnet:...` tag'i bulunamadı.
HIGH      microsoft/mssql-server-windows-ex…  windows/docker/database/Dockerfile:2 …  Docker Hub'da `microsoft/mssql-server-windows-express:...` tag'i bulunamadı.
HIGH      microsoft/windowsservercore:10.0.…  windows/docker/api/Dockerfile.builder…  Docker Hub'da `microsoft/windowsservercore:...` tag'i bulunamadı.
```

Ham JSON: [`atsea-sample-shop-app.json`](./scans/atsea-sample-shop-app.json)

## Çıkarılan dersler

- **EOL zamana bağlıdır.** 2024'te güncel olan `node:18`, 2026'da yüksek risk. Tarama bir kez yapılıp bırakılacak bir iş değil.
- **Silinmiş tag, EOL'den önce gelir.** `java:8-jdk-alpine` gibi tag'ler kaldırıldığında build tekrar üretilemez; EOL verisi olmasa bile bu yüksek riskli bir durumdur.
- **Precision en az recall kadar önemli.** 35 Dockerfile'da 0 bulgu ve düzeltilen bir `scratch` yanlış pozitifi, "her şeye kırmızı yanan" bir araca göre daha kullanılabilir.

# Baseline: kontrollü benimseme

BaseGuard'ı olgun bir repoya ilk kez eklediğinizde genellikle onlarca eski bulgu
çıkar. Hepsini tek PR'da düzeltmek gerçekçi değildir. `--fail-on high` ile
başlamak pipeline'ı kırmızıya çeker; ekip de aracı kapatır.

Baseline modu bu geçiş problemini çözer: **mevcut borç görünür kalır, ama yalnızca
yeni veya kötüleşen riskler CI kapısını kapatır.**

## Kullanım

```bash
# 1. Mevcut durumu dondur (ilk çalıştırma)
baseguard scan . --out baseguard-baseline.json --fail-on critical

# 2. Sonraki taramalarda baseline ile karşılaştır
baseguard scan . --baseline baseguard-baseline.json --fail-on-new high
```

`--fail-on critical` ilk taramada kapıyı açık tutar. Asıl kapı ikinci komuttadır:
`--fail-on-new high` yalnızca `new` ve `worsened` bulguları `high` eşiğinde
değerlendirir.

`--baseline` verildiğinde `--fail-on-new` kullanılmazsa `--fail-on` (veya
politikadaki `fail_on`) eşiği yeni/kötüleşen bulgular için de geçerli olur.

Örnek çıktı:

```text
BaseGuard container image risk report
7 Dockerfile · 8 imaj · 5 bulgu · 1 bastırıldı
Baseline 2026-12-09 · yeni 1 · kötüleşen 0 · iyileşen 0 · çözülen 2 · değişmeyen 4

DURUM   RISK      IMAGE               WHERE                           WHY
YENİ    HIGH      node:14-alpine      analytics/Dockerfile:1 (final)  node 14 desteği 2023-04-30 tarihinde bitti.
                  ↳ düzeltme: node:26-alpine
AYNI    HIGH      postgres:11-alpine  db/Dockerfile:2 (final)         postgresql 11 desteği 2023-11-09 tarihinde bitti.
...
Kapı kapalı: 1 yeni/kötüleşen bulgu high eşiğini aşıyor.
```

## Durumlar

| Durum | Anlamı | Kapıyı kapatır mı? |
|---|---|---|
| `new` | Baseline'da olmayan aktif bulgu | Evet, eşiği aşıyorsa |
| `worsened` | Aynı bulgu, daha yüksek risk kademesi | Evet, eşiği aşıyorsa |
| `improved` | Aynı bulgu, daha düşük risk kademesi | Hayır |
| `unchanged` | Aynı bulgu, aynı risk | Hayır |
| `resolved` | Baseline'da aktif, şimdi tamamen kaybolmuş | Hayır; bilgi |
| `suppressed` | Baseline'da aktif, şimdi politika ile bastırılmış | Hayır; çözüm sayılmaz |

Bastırılan bulgu ayrı sayılır. Böylece “düzelttim” ile “görmezden gelinmesine
karar verdim” raporlamada karışmaz.

## Eşleştirme nedir?

Bulgular satır numarasıyla değil, sabit kimlikle eşleştirilir:

```text
image-risk:node:16-alpine:runtime
```

Bu kimlik imaj adı, tag ve aşamadan (runtime/build) türetilir. Dockerfile içinde
satırlar kaydığında baseline bozulmaz. İmaj adı veya tag değişirse bu yeni bir
bulgudur; bu bilinçli bir tercihtir, çünkü farklı bir imaja geçiş gerçekten yeni
bir tedarik zinciri kararıdır.

## CI'da baseline yönetimi

Baseline'ı repoya her taramada yeniden yazmayın; yoksa yeni riskler bir sonraki
taramada “mevcut borç” haline gelir ve kapı anlamsızlaşır. İki yaygın yaklaşım:

1. **Kabul edilen borç dosyası:** Baseline'ı bilinçli olarak güncelleyin ve PR'da
   değişikliğini gösterin. Güncelleme ayrı bir review konusu olur.
2. **Ana dal artefaktı:** `main` üzerinde periyodik tarama yapıp sonucu artefakt
   olarak saklayın; PR'lar bu artefaktı indirip karşılaştırsın.

İkinci yaklaşımın özeti:

```yaml
# main: baseline üret
- run: baseguard scan . --out baseguard-baseline.json --fail-on critical
- uses: actions/upload-artifact@v7
  with:
    name: baseguard-baseline
    path: baseguard-baseline.json

# PR: baseline ile karşılaştır
- uses: actions/download-artifact@v8
  with:
    name: baseguard-baseline
- run: baseguard scan . --baseline baseguard-baseline.json --fail-on-new high
```

Baseline dosyası `baseguard scan --out` çıktısı olmalıdır. SARIF veya başka bir
JSON formatı baseline olarak kabul edilmez; hatalı dosya `Baseline hatası` ile
açıkça reddedilir.

## Dashboard

Rapor JSON'unda `baseline` alanı varsa dashboard:

- yeni / kötüleşen / iyileşen / değişmeyen / çözülen / bastırılan sayılarını,
- her bulgu kartında diff rozetini,
- çözülen bulguların listesini

gösterir. Dashboard'a kendi diff raporunuzu sürükleyerek deneyebilirsiniz.

## Sınırlar

- Baseline bir güvenlik kararı değil, geçiş aracıdır. Süresi belirsiz şekilde
  yaşayan bir baseline, susturma listesine dönüşür.
- Çözülen bir bulgu, imajın güncellendiği anlamına gelmez; Dockerfile'dan
  kaldırılmış veya artık taranmayan bir yol da olabilir.
- Baseline üretildiği andaki Docker Hub ve endoflife.date verisini taşır. Çok eski
  baseline'larda veri kaynaklı durum değişmeleri görülebilir.

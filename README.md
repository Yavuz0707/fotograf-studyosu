# Fotoğraf Stüdyosu

[English README](README.en.md)

JPEG, PNG veya WebP fotoğrafları kendi API bilgilerinle iyileştir, sonucu
orijinalle karşılaştır ve indir. FLUX.2 Klein 9B sade restorasyon talimatını,
FLUX.2 Dev ve Gemini ortak profesyonel fotoğraf talimatını kullanır.

## Yerel kullanım

Node.js 22 veya üzeri gerekir. Ek npm paketi kurulmaz.

```powershell
node .\server.mjs
```

Tarayıcıda [Fotoğraf Stüdyosu’nu](http://127.0.0.1:3000) aç. **Model** listesinden
sağlayıcıyı seç. **API bilgileri** yanındaki bilgi düğmesi, seçilen sağlayıcı
için anahtar alma adımlarını açar. Fotoğrafı seç ya da yükleme alanına sürükle,
**İyileştir** düğmesine bas ve **Sonucu indir** ile görseli kaydet.

Sağlayıcıyı değiştirdiğinde API alanları temizlenir. İki Cloudflare modeli
arasında geçişte aynı API Token ve Account ID alanları kullanılır. Anahtar
her model değişiminde tekrar maskelenir. Orijinal fotoğraf ve varsa önceki
sonuç görünür kalır. Sonucun altında kullanılan model yazar. Her gönderim
tek üretim isteği başlatır.

## Modeller ve API bilgileri

- **Cloudflare · FLUX.2 Klein 9B** varsayılan modeldir. **API Token** ve
  **Account ID** alanlarını doldur. Cloudflare panelinde **Workers AI → Use REST
  API → Create a Workers AI API Token** yolunu izle ve aynı sayfadan **Account
  ID** değerini kopyala. [Workers AI REST API rehberi](https://developers.cloudflare.com/workers-ai/get-started/rest-api/).
- **Cloudflare · FLUX.2 Dev — Profesyonel Fotoğraf** aynı **API Token**,
  **Account ID** ve yardım rehberini kullanır. Düzenleme, kompozisyonu ve yüz
  hatlarını koruyarak ayrıntıları belirginleştirmeyi ve doğal ten tonlarıyla
  gerçekçi, sinematik ışık kullanmayı hedefler. [FLUX.2 Dev model belgeleri](https://developers.cloudflare.com/workers-ai/models/flux-2-dev/).
- **Google Gemini · 3.1 Flash Image** ücretlidir. Google AI Studio’da **API Keys
  → Create API key** yolunu izle, bir Google projesi seç ve anahtarı kopyala.
  Aynı projede ücretli Gemini API faturalandırmasını etkinleştir. Anahtar
  oluşturmak tek başına ücretli görsel düzenlemeyi etkinleştirmez. İsteklerin
  ücreti anahtarın bağlı olduğu projeye yansır. [API anahtarları](https://aistudio.google.com/apikey),
  [faturalandırma](https://ai.google.dev/gemini-api/docs/billing),
  [fiyatlandırma](https://ai.google.dev/gemini-api/docs/pricing).

## Görsel boyutları ve veri akışı

Uygulama tek bir JPEG, PNG veya WebP dosyası kabul eder. Girdi en fazla 8 MB,
eşzamanlı işlem sayısı ikidir. Sağlayıcı işlemi için 120 saniye, ayrı ayrı
okunan sağlayıcı yanıtları için 24 MB sınırı uygulanır.

- Cloudflare modelleri tek referans görsel alır. Tarayıcı, Klein için referansı
  512 × 512 piksele sığdırır. Dev için her kenarı 512 pikselin altında tutar.
  İki modelde de `width` ve `height` parametreleri kaynak en-boy oranına en
  yakın çıktı boyutunu ister. Boyutlar kenar başına 256–1920 piksel aralığındadır.
  Aynı orana sahip birden fazla boyut varsa uzun kenar Klein için 1024, Dev için
  1536 piksele en yakın seçilir. Cloudflare farklı boyut döndürürse uygulama
  istenen ve dönen boyutları gösterir. [Workers AI referans ve boyut sınırları](https://developers.cloudflare.com/changelog/post/2025-11-25-flux-2-dev-workers-ai/).
- Gemini tek bir referans fotoğraf alır. Uygulama `imageConfig.imageSize`
  parametresiyle **1K** çıktı ister ve en-boy oranı seçimini referans görsele
  göre Gemini’ye bırakır. [Gemini görüntü boyutları](https://aistudio.google.com/api-reference/generate-content).

Tüm modellerde indirilen dosya, sağlayıcıdan alınan görselin kendisidir.

Tarayıcı, API bilgilerini yalnızca aynı kökendeki iyileştirme isteğinde gönderir.
Uygulama anahtarları veya fotoğrafları dosyaya, veritabanına, loga, URL’ye ya da
tarayıcı depolamasına yazmaz. Sunucu, fotoğrafı seçilen sağlayıcıya HTTPS ile
aktarır. Bir sunucu operatörü canlı isteği görebilir. Yalnızca güvendiğin bir
sunucuda API bilgilerini kullan.

Sunucu aynı kökenden gelen istekleri kabul eder ve yalnızca kodda tanımlı
sağlayıcı adreslerine bağlanır. Görsel türü dosya imzasıyla da kontrol edilir.
Yerel ortam dosyaları, özel anahtarlar ve loglar Git dışında tutulur.

## Uzak kullanım

Yerel HTTP yalnızca `127.0.0.1` adresine bağlanır. Ağ üzerinden erişim için
geçerli bir sertifika ile HTTPS gerekir. Bu örnekte 443 portu açık olmalı ve
Node sürecinin porta erişim izni bulunmalıdır.

```bash
APP_ORIGIN=https://demo.example.com PORT=443 BIND_HOST=0.0.0.0 \
TLS_CERT_FILE=/path/to/fullchain.pem TLS_KEY_FILE=/path/to/privkey.pem \
node server.mjs
```

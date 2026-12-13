# Meowdesk

Claude Code, Codex ve Antigravity ajanlarını tek pencerede yöneten masaüstü uygulaması. Bir Müdür işe alırsın; işi o böler, işçi ajanları o açar. Ajanlar 3B bir ofiste kedi olarak çalışır, istersen düz terminallerden izlersin.

> Geliştirme aşamasında. macOS'ta denendi; Windows henüz denenmedi, hazır kurulum paketi yok.

![3B ofis: Müdür ve üç işçi ajan](docs/screenshots/office.png)

| Müdürü işe al | Terminal modu ve onay kartı |
| - | - |
| ![Araç, model ve efor seçimi](docs/screenshots/hire.png) | ![Yan yana terminaller ve onay kartı](docs/screenshots/terminal.png) |

![Değişiklik inceleme ve satır yorumu](docs/screenshots/review.png)

<sub>Ekran görüntüleri örnek verilerle alınmıştır.</sub>

## Neler yapar

- **Müdür:** araç, model ve efor seçerek işe alırsın. İşçi ajan açar, bekler, raporunu ve farkını okur, ek talimat gönderir, yapılacaklar tahtasını yazar. Yeni ajan açmadan önce onayını ister (proje bazında kapatılabilir) ve eş zamanlı ajan sınırını aşamaz.
- **Ayrı worktree:** Müdür ana klasörde, işçiler kendi git worktree'sinde (`~/.meowdesk/worktrees`) çalışır. Worktree son commit'ten açılır.
- **İnceleme:** farkı gör, satıra yorum yazıp ajana yolla, ana dala al ya da at. Ana dala almayı yalnız sen yaparsın. İçinde alınmamış iş kalmayan worktree kendiliğinden silinir.
- **Onay kartları:** izin isteyen komutlar ofisteki kedinin ya da terminalin üzerinde sorulur.
- **İki mod:** 3B ofis ve 1, 2 ya da 4 bölmeli terminal.
- **Ayarlar:** işçi modelleri, izin modu, kendi komutun, bildirimler, tema, Türkçe ve İngilizce.

## Kurulum

Gerekenler: Node.js 24+, git ve en az bir ajan aracı ([Claude Code](https://claude.com/claude-code), Codex ya da Antigravity). Her araç kendi aboneliğinle çalışır; uygulama şifre ya da anahtar saklamaz. İlk açılıştaki sihirbaz kurulu ve giriş yapılmış olanları gösterir.

    git clone https://github.com/meteciftci/meowdesk.git
    cd meowdesk/app
    npm install
    npm start

Uygulama olarak paketlemek için (`app/release/` altına yazılır):

    npm run pack    # yalnız .app, imzasız; kendi bilgisayarında denemek için
    npm run dist    # imzalı ve noter onaylı .dmg + .zip

`dist` için anahtar zincirinde bir "Developer ID Application" sertifikası ve ortam değişkenleri gerekir: `APPLE_KEYCHAIN_PROFILE` (`xcrun notarytool store-credentials` ile kaydedilen profil adı) ya da `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

## Bilinmesi gerekenler

- Gerçek komut satırı araçları gömülü terminalde çalışır; durum ve onaylar her oturuma özel kancalarla gelir. Global araç ayarların değiştirilmez.
- Codex ilk açılışta uygulamanın kancaları için güven ister. Antigravity, Müdür araçlarının her biri için kendi terminalinde izin sorar.
- Pencereyi kapatmak ajanları durdurmaz; menü çubuğundaki 🐱 üzerinden çıkılır.
- Plan ve kararlar: [docs/grill/meowdesk-masaustu.md](docs/grill/meowdesk-masaustu.md).

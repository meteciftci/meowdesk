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

## Bilinmesi gerekenler

- Gerçek komut satırı araçları gömülü terminalde çalışır; durum ve onaylar her oturuma özel kancalarla gelir. Global araç ayarların değiştirilmez.
- Codex ilk açılışta uygulamanın kancaları için güven ister. Antigravity, Müdür araçlarının her biri için kendi terminalinde izin sorar.
- Pencereyi kapatmak ajanları durdurmaz; menü çubuğundaki 🐱 üzerinden çıkılır.
- Plan ve kararlar: [docs/grill/meowdesk-masaustu.md](docs/grill/meowdesk-masaustu.md).

## Web arayüzü (ilk sürüm)

Depodaki ilk sürüm: tarayıcıda açılan, yalnız Claude lead'i çalıştıran yerel arayüz.

### Kurulum (başka bir bilgisayarda)

Gerekenler: Node.js 20+ ve Claude Code (abonelikle `claude auth login`). İsteğe bağlı: git, Codex, Antigravity (`agy`) ve sidekicks eklentisi. Kurulum hangilerinin kurulu ve giriş yapılmış olduğunu listeler, eksikler için komutu yazar; kendisi kurmaz ve giriş yapmaz. Aynı listeyi sonradan `ofisi-baslat kontrol` verir. Bu klasörü bilgisayara kopyala ya da klonla, sonra:

- macOS / Linux: `./kur.sh`
- Windows: `kur.cmd` (çift tıklanabilir)

Kurulum bağımlılıkları indirir ve `ofisi-baslat` komutunu ekler. Komut sunucuyu açar ve varsayılan tarayıcıda ofisi gösterir; zaten çalışıyorsa yalnız tarayıcıyı açar. Terminali kapatınca ya da Ctrl+C ile durur.

Projeler varsayılan olarak ev dizinindeki `Projects` klasöründen listelenir (`OFIS_ROOT` ile değişir); başka klasörler arayüzden eklenir.

### Çalıştırma

    npm start

Terminalde yazılan `?t=` bağlantısını tarayıcıda aç. Ön koşul: `claude auth login`.
`~/Projects` altındakiler hazır listelenir; ev klasöründen başka klasör "+ Klasör ekle" ile eklenir (`OFIS_ROOT`, `OFIS_PORT` ile varsayılanlar değişir).
Eski bir oturuma tıklamak yalnız konuşmayı gösterir; sürdürmek için "Devam et".

### Bilinmesi gerekenler

- Lead, projenin ve kullanıcının Claude ayarlarıyla çalışır; izin isteyen araçlar ekrana düşer.
- Kullanım limitleri 5 dakikada bir her aracın kendisinden okunur (Claude: Agent SDK'nın deneysel kullanım sorgusu, Codex: `codex app-server`, Gemini: `agy -p /usage`); model çağrılmaz, eklenti gerekmez. Kurulu olmayan araç görünmez.
- Konuşma kaydı `data/` altında tutulur (Git dışı). Sunucu kapanırsa çalışan ajanlar durur.
- Ofis 3D'dir (Three.js): ajanlar kedi olarak görünür; sürükle her yöne döndürür, tekerlek yakınlaştırır. Kediye tıklayınca yüz yüze görünüme geçilir ve kartı açılır (onay ver/reddet, raporu oku); Esc ofise döndürür. İşi biten kedi molaya çıkar: kahve, telefon, kitap, konsol oyunu, uyku, tırmalama ya da sadece sıkılma. Bazen molayı kendi masasında yapar; müdür de seni beklerken masasında oyalanır. Arayüzde lead'e "Müdür" denir: "Müdür işe al" oturum açar, "Müdürü kov" kapatır. Sahnede 6 alt ajan masası vardır; fazlası Açık ajanlar listesinde görünür.
- Panolar tıklanır: beyaz tahta lead'in yapılacaklar listesi, mantar pano ajan görevleri, sunucu dolabı Git durumu (sağ üstteki düğmeler de açar).
- Zor bir iş bitince (10+ araç ya da 2 dakikadan uzun) ve yapılacaklar tamamlanınca konfeti; 3 dakikayı aşan işte kedi terler, hata alan başını masaya koyar; yan yana gelen kediler sohbet eder.
- Hoparlör düğmesi sesleri açar (miyav, klavye, kutlama); varsayılan kapalıdır.
- Zil düğmesiyle tarayıcı bildirimi açılır: sekme arkadayken onay isteği ve biten iş haber verilir.

## Lisans

[MIT](LICENSE). Claude, OpenAI ve Gemini adları ve işaretleri sahiplerine aittir; yalnız ilgili aracı tanıtmak için kullanılır. İşaret çizimleri [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT) paketindendir.

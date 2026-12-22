# DJ Arwenn – galerija

## Fotogalerija za produkcijski pregled (PR #45)

`/galerija.html` prikazuje 22 odobrenih fotografij. Osemnajst iz obstoječe
izbire dopolnjujejo štiri fotografije z decembrskega nastopa (0448–0451).
Vsaka ima lokalni predogled in večjo različico WebP. Produkcijski seznam
statičnih datotek dovoljuje samo teh 44 slikovnih datotek. Pet izločenih
različic ostane v obstoječi zgodovini repozitorija.

Fotogalerija bere slike z istega spletnega mesta. Cloudinary se uporablja
v ločenem toku za videe. Predogled je mogoče preveriti iz korena
repozitorija s `python3 -m http.server 8000` na
`http://localhost:8000/galerija.html`. Produkcijska objava PR #45 čaka na
potrditev lastnika.

Zasebne sličice pripravi zunaj spletnega repozitorija. Oba originalna
ZIP-a lahko skripti podaš v mapi `--originals`. V tem primeru preveri
SHA‑256 ZIP-ov ter SHA‑256 in CRC vsakega člana in iz 73 izvornih fotografij
izdela večje različice WebP. Brez `--originals` pripravi samo sličice iz
preglednega paketa. Potrebuje Python 3.11+ in Pillow.

```sh
python3 scripts/prepare-gallery.py \
  --review /zasebno/DJ_ARWENN_PREGLED_ZA_ARIO.zip \
  --originals /zasebno/originali \
  --output /zasebno/galerija
```

Arhivski zapis lahko po pregledu in odobritvi dobi `approved: true` in
izrecen `posterPath` oziroma `mediaPath` v obliki
`gallery/posters/<ID>.webp` oziroma `gallery/media/<ID>.mp4` ali `.webp`.
Za zunanje gostovanje se uporabi `hosted: true` in HTTPS
`mediaBaseUrl` z zaključno poševnico. Za video sta podprta odobren
zunanji MP4 ali preverjena javna povezava do objave na Instagramu ali
Facebooku. Pred odobritvijo preglej celoten posnetek in zvočno sled, vključno
s prisotnostjo otrok, zasebnostjo in pravicami za spletno objavo.

### Odobritev arhivskih fotografij

Zasebni predogled izvozi odločitve v JSON. Izvoz in paket WebP
obdrži zunaj javnega repozitorija. Pripravi mapo za pregled sprememb:

```sh
python3 scripts/stage-gallery-photos.py \
  --registry /zasebno/gallery-manifest-private.json \
  --decisions /zasebno/odlocitve.json \
  --photos /zasebno/galerija/media \
  --posters /zasebno/galerija/posters \
  --output /zasebno/priprava-za-pr
```

Skripta v novo mapo zapiše samo izrecno potrjene fotografije in njihove
sličice, posodobljen manifest in točne poti za Cloudflare. Obstoječe
odobritve ohrani. Pred prenosom na razvojno vejo preglej spremembe
manifesta in seznam datotek. Če je nov nastop še brez zapisa, mu najprej
dodaj prost ID v popis in v manifest. Nato ga preglej v zasebnem okolju
in pripravi njegove WebP različice po istih poteh.

Za odobren YouTube vir uporabi `approved: true` in `youtubeId` s
preverjeno enajstmestno oznako javnega ali nenavedenega videa. Stran
naloži predvajalnik z `youtube-nocookie.com` šele po kliku obiskovalca.
Pred uvedbo preveri dovoljenje za vdelavo, dejansko predvajanje in
morebitne omejitve Content ID. Nenavedeni posnetki so dostopni vsem,
ki dobijo povezavo, tudi če jo dobijo prek vdelave.

## Cloudinary Free – pilot in kvota

Uporabi Free brez kartice in dodatkov. V nastavitvah nalaganja naj bodo
varnostne kopije ter vhodne in samodejne pretvorbe izklopljene. V pilot
naloži samo sintetični MP4 v izvirni obliki, z enoličnim public ID-jem
`dj-arwenn/pilot/gallery-v1`. Zabeleži Free plan, kredite, shrambo,
promet in pretvorbe neposredno pred nalaganjem, po nalaganju in po enem
predvajanju. API in konzola se osvežujeta periodično. Če je sprememba
pod natančnostjo prikaza, zabeleži razliko kot neizmerljivo na prikazu.

Za odobren video na razvojni veji uporabi dokumentirani originalni MP4
z ID-jem `dj-arwenn/media/<ID>`. V manifest vpiši `approved: true`,
`cloudinary: {"cloud":"IME_OBLAKA","version":1234567890}` in po potrebi
`posterPath: "gallery/posters/<ID>.webp"`. Različico prepiši iz izvirnega
dostavnega URL-ja. URL predvajanja nima parametrov za pretvorbo. Galerija
uporablja lokalne sličice, originalni video pa pripravi po odprtju
kartice in nalaga ob kliku na predvajanje. Pilot ne potrebuje dostopa
do kandidatov iz arhiva.

### Razvojni Worker za kvoto

`integrations/gallery-quota/wrangler.jsonc` določa ločen Worker z urnim
cron sprožilcem in stanjem v SQLite Durable Object na Workers Free.
`wrangler.gallery-preview.jsonc` predstavlja ločen razvojni Worker za
galerijo. Nima povezave s produkcijskim D1 ali rezervacijskimi integracijami.
Za celovit razvojni test rezervacij je potrebna ločena testna baza.

V Worker za kvoto zasebno dodaj `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET` in neodvisni naključni `GALLERY_ADMIN_TOKEN`. Za
opozorila uporabi zasebni Apps Script iz `integrations/gallery-quota/mail.gs`.
V Script Properties vnesi `GALLERY_RECIPIENT`, `GALLERY_QUOTA_ORIGIN`
(osnovni HTTPS naslov razvojnega Workerja brez končne poševnice) in naključno
skrivnost `GALLERY_MAIL_TOKEN`. Enako skrivnost nastavi med Worker secrets.
Za `pollGalleryAlerts` namesti časovni sprožilec na pet minut. Apps Script
sam bere in potrjuje opozorila z ločeno skrivnostjo. Za pošiljanje potrebuje
Google dovoljenje MailApp. Obstoječi Gmail most za rezervacije je ločen.
Skrivnosti vnesi v nadzorni plošči ali prek `wrangler secret put`.

- `GET /admin` vrne urejeno meritev, dovoljenja, število čakajočih obvestil in kodo zadnje neuspele meritve. Kodirano napako zabeleži tudi urni zagon. Javni status še naprej vrne le stanje predvajanja.
- `POST /check` sproži preverjanje pred urnim rokom. `POST /resume` po sveži
  meritvi ročno sprosti vsak ukrep, katerega prag ni več dosežen.
- `POST /test-mail` doda namensko testno sporočilo v čakalno vrsto.
  Potrdi prejem v predalu z neponovljivim ID-jem iz odgovora. Preizkus ne
  spreminja porabe, pragov ali dovoljenj za predvajanje.
- Ti postopki zahtevajo glavo `Authorization: Bearer` z zasebno
  skrivnostjo. `GET /status` vrne samo dovoljenje za predvajanje.
- Pri 70 % se pošlje opozorilo, pri 85 % se ustavi nadzorovani uvoz in pri
  95 % predvajanje v galeriji. Napaka pri meritvi ali vzorec, starejši od
  dveh ur, začasno zapre obe poti. Cloudinary meri na ravni računa in podatke
  osvežuje z zamikom. Urna kontrola ne postavlja zgornje meje porabe.
- Ko poraba pade pod določen prag, se opozorilo lahko ob ponovnem dvigu
  znova sproži. Apps Script potrdi ID po uspešnem pošiljanju. Prekinjen
  poskus dostave ostane v čakalni vrsti in je viden v dnevniku izvajanja.
  Po pregledu predala lahko skrbnik ponovno obravnava ta ID.
- Worker bere podatke in ne kliče obračunskih API-jev. Nastavitve plačil
  v Cloudinaryju se upravljajo ločeno.

Za razvojni Worker galerije zasebno nastavi
`GALLERY_CLOUDINARY_CLOUD_NAME` in `GALLERY_CLOUDINARY_SIGNING_SECRET`.
Za novo dostavo uporabi `type=authenticated` in manifestno polje
`cloudinary.delivery: "authenticated"`. Galerija uporablja lokalno
sličico. Brskalnik zahteva izvirni MP4 šele pri predvajanju, Worker
preveri kvoto in odobritev ter izda podpisano preusmeritev brez pretvorbe.

Prag 95 % ustavi izdajanje novih podpisanih povezav. Že izdano povezavo
je mogoče deliti in ponovno uporabiti, povezava do starega javnega
`upload` videa pa lahko še naprej deluje. Če je potreben poseg na
ponudniku, je mogoče odobreni video preimenovati ali spremeniti vrsto
dostave z invalidacijo CDN in uskladiti manifest. Invalidacija potrebuje
čas in ne more preklicati že prenesenih kopij. Časovno podpisani prenosi
mimo CDN povečajo porabo pasovne širine, podpisovanje s CDN žetoni pa
je namenjeno višjim paketom.

Lokalni simulirani preskusi:

```sh
node --test integrations/gallery-quota/worker.test.mjs
```

## Novi nastopi

1. Originale nastopa spravi v zasebno mapo.
2. Enkrat poženi `scripts/prepare-gallery-event.py` z argumenti
   `--source`, `--output`, `--month YYYYMM`, `--manifest` in
   `--inventory`. Kot prvi zasebni popis uporabi `01_VSI_MEDIJI.csv`,
   pozneje pa zadnji izvoženi `event-inventory-private.csv`. Za manifest
   uporabi zadnji zasebni katalog. Za vsak nastop izberi novo izhodno mapo.
3. Izhod vsebuje nove ID-je, oznake enakih SHA-256, večje slike in sličice
   WebP, MP4 za predvajanje ter popis za zasebni pregled. Manifest doda
   zapise s statusom nepotrjeno. Razširjeni manifest in izvorni popis
   shrani zasebno. Originali ostanejo v vhodni mapi.
4. Preglej celotne posnetke, vidne goste in otroke ter zvok in dovoljenja.
   V zasebnem mobilnem pregledovalniku potrdi posamezne medije (ali izbor
   v prednostnem pogledu) in izvozi odločitve.
5. Uporabi `scripts/stage-gallery-approved.py --registry ... --decisions ... --media ... --posters ... --output ...`.
   Privzeto pripravi WebP in preveri videe. Dvojniki ostanejo v zasebnem
   arhivu. `--upload-videos` uporabi šele po odobritvi videov in po
   zagonu zasebnega nadzora kvote. Skripta preveri kvoto pred vsakim
   novim videom, uporabi stabilne ID-je in onemogoči prepisovanje.
   Na razvojno vejo prenesi samo izrecno potrjene datoteke in izhodni
   `gallery/data/manifest.json` z odobrenimi zapisi. Zasebni register ni
   del javne veje ali statičnih sredstev. Končna potrditev produkcije je
   ločen korak.

## Git build za Cloudflare Pages

Ukaz za gradnjo je `sh scripts/build-pages-from-git.sh`, izhodna mapa pa
`dist/pages`. Obstoječa povezava `DJ_ARWENN_ORIGIN` ostane potrebna
za rezervacije in druge dinamične poti. Celotna domača stran in galerija
se strežeta iz statičnih datotek gradnje.

Vir gradnje je ista revizija Git, ki vsebuje odobrene spletne kopije
32 arhivskih fotografij. Gradnja preveri vseh 64 poti in kontrolnih vsot v
`gallery/data/approved-photos.sha256`. Ob manjkajoči ali spremenjeni kopiji
se ustavi. V različico dodaj samo potrjene spletne izpeljanke. Izvirniki,
zasebni manifesti, neodobreni izdelki, ZIP in prijavni podatki ostanejo zunaj
javnega repozitorija. Nastavitev produkcijske gradnje sledi potrditvi PR-ja.

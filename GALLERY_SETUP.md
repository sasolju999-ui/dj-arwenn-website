# DJ Arwenn – galerija 23 fotografij

Ta veja doda novo galerijo na mesto obstoječega »Utrinki kmalu« v razdelku `#utrinki`.

**Pomembno:** Galerija se vključi šele, ko je dosegljiva prva fotografija
`assets/gallery/01-thumb.webp`. Do takrat obiskovalci vidijo obstoječo
sekcijo, brez manjkajočih slik. Datumov rezervacij, forme in API-jev ne spreminjamo.

## Vsebina
- 23 odobrenih različic (vključno z obema fotografijama izpod šotora).
- 23 velikih slik: `assets/gallery/01.webp` ... `23.webp`
- 23 predogledov: `assets/gallery/01-thumb.webp` ... `23-thumb.webp`
- Kategorije: Nastopi, Portreti, Utrinki.
- Dvojezična galerija, povečevanje posamezne fotografije, puščice, ESC, lazy loading.

## Zahtevani medijski fajli

Iz paketa `DJ_Arwenn_GALERIJA_23_za_splet_2026-11-05.zip`
se v repozitorij na **to vejo** prenese samo vsebina mape
`DJ_Arwenn_spletna_galerija/assets/gallery/` (vseh 46 datotek),
v GitHub mapo `assets/gallery/`.

GitHub ne zna uporabiti ZIP arhiva kot slike: vsaka datoteka mora biti
v repozitoriju ločeno. Fotografij ne kopirajte iz prvotnega 34 MB
arhivskega ZIP, ker so te velikosti neprimerne za splet.

## Po nalaganju
1. Preveriti obstoj `assets/gallery/01-thumb.webp` do `23-thumb.webp`.
2. Lokalno ali na Cloudflare Pages preview preizkusiti mobilni prikaz
   360/390/430px, tab filtrov, povečavo in preklop SI/EN.
3. Šele nato združiti PR v `main`.
4. Na živi strani odpreti `https://djarwenn.pages.dev/#utrinki`.

Obstoječa sekcija s povezavami na Facebook, Instagram in Linktree ostane.

## Razvojni predogled Gallery V1 (PR #45)

Za lokalni pregled iz korena repozitorija zaženi `python3 -m http.server 8000`
in odpri `http://localhost:8000/galerija.html`. Predogled prikazuje
isto odobreno izbiro 18 spletnih fotografij kot domača stran in popis
433 Instagram medijev z obstoječimi arhivskimi ID-ji. Lokalni statični
strežnik ne vključuje rezervacijskega API-ja.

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

`CLOUDINARY_URL` nastavi v zasebnem okolju ali upravljalniku skrivnosti.
Za nadzor uporabi bralno dovoljenje, če ga račun podpira. Ključev in
izpisa zasebne porabe ne kopiraj v repozitorij.

```sh
python3 scripts/cloudinary-gallery.py --snapshot /zasebno/pred-nalaganjem.json
python3 scripts/cloudinary-gallery.py --state /zasebno/cloudinary-stanje.json
```

Razporejevalnik lahko drugi ukaz zažene na šest ur. Pri prehodu 70 %, 85 %
ali 95 % izpis vsebuje novo opozorilo v polju `alerts`. Po padcu pod prag
je opozorilo ob naslednjem prehodu spet aktivno. Pri 95 % ukaz z izhodom 2
zahteva premor novih nalaganj. Spremljevalnik bere samo porabo in ne
spreminja paketa ali obračunavanja. Obstoječa dostava ostane odvisna od
omejitev Cloudinaryja. Meritev in opozorila zahtevajo aktiven Free račun.

Na Windows lahko Task Scheduler vsakih šest ur zažene
`powershell -NoProfile -File C:\pot\do\scripts\watch-cloudinary-gallery.ps1`
v prijavljeni uporabniški seji. Ukaz prikaže namizno opozorilo samo
ob novem prehodu praga. Na računalniku mora biti dostopen Pythonov
zaganjalnik `py`, skrivnost pa mora biti na voljo samo zasebnemu procesu.


## Novi nastopi

1. Originale nastopa spravi v zasebno mapo.
2. Enkrat poženi `scripts/prepare-gallery-event.py` z argumenti
   `--source`, `--output`, `--month YYYYMM`, `--manifest` in
   `--inventory`. Kot prvi zasebni popis uporabi `01_VSI_MEDIJI.csv`,
   pozneje pa zadnji izvoženi `event-inventory-private.csv`. Za manifest
   uporabi zadnji katalog. Za vsak nastop izberi novo izhodno mapo.
3. Izhod vsebuje nove ID-je, oznake enakih SHA-256, večje slike in sličice
   WebP, MP4 za predvajanje ter popis za zasebni pregled. Manifest doda
   zapise s statusom nepotrjeno. Sanitizirani `manifest.json` je pripravljen
   za pregled na razvojni veji v `gallery/data/manifest.json`. Izvorni popis
   ostane zaseben, originali pa ostanejo v vhodni mapi.
4. Preglej celotne posnetke, vidne goste in otroke ter zvok in dovoljenja.
   Za potrjene ID-je uporabi pripravo fotografij iz tega dokumenta in
   naloži samo potrjene MP4. Posodobi razvojni manifest po preverjanju
   dostavnih URL-jev. Končna potrditev produkcije ostaja ločen korak.

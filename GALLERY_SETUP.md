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

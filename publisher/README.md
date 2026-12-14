# DJ Arwenn Publisher V1

## Zasebni pregled

Apps Script iz mape `review/` namesti v projekt lastnika gradiva. Kopiraj `Code.gs`, `Publishing.gs`, `Index.html` in manifest. Nastavi Drive API v3. Spletna aplikacija se izvaja **kot prijavljeni uporabnik**, dostop pa zahteva Google račun na seznamu `REVIEW_USERS`. Vpiši samo pooblaščene recenzente. Projekt skripte ureja lastnik. Recenzenti potrebujejo bralni dostop do ustreznih map in uredniški dostop do preglednice odločitev. Nastavitve deljenja preveri tudi v Driveu.

V Script Properties nastavi:

| Nastavitev | Vrednost |
|---|---|
| `REVIEW_USERS` | E-pošte pooblaščenih recenzentov, ločene z vejico |
| `REVIEW_INPUT_ROOT` | ID obstoječe mape vhodnih gradiv |
| `REVIEW_EDITED_ROOT` | ID obstoječe mape obdelanih gradiv |
| `REVIEW_SHEET` | ID zasebne Google preglednice |
| `REVIEW_ARCHIVE_CSV` | ID zasebnega popisa `01_VSI_MEDIJI.csv` |
| `REVIEW_ARCHIVE_CATALOG` | ID zasebnega vizualnega kataloga |
| `METRICOOL_USER_ID`, `METRICOOL_BRAND_ID`, `METRICOOL_API_TOKEN` | Izbirna povezava za preverjanje vnosov prek Metricool API |

Preglednica potrebuje zavihek `Odločitve` z glavo `Revision | Reviewer | Event | Media | SHA256 | Decision` v A1:F1 in zavihek `Objave` z glavo `Time | Key | Publication` v A1:C1. Te zavihke ureja aplikacija. Zgodovina odločitev in objav se dodaja po vrsticah. Prazne odločitve imajo stanje »Za pregled«.

Ob osvežitvi center zazna datumske dogodke `YYYY-MM-DD` v obeh mapah ter mapi `YYYY-MM-DD_HQ` in `YYYY-MM-DD_Promo` med obdelanimi. Medije predvaja Drive pod prijavo recenzenta. Vsaka odločitev velja za konkretno datoteko in njeno kontrolno vsoto SHA-256. Če ponudnik kontrolne vsote še ne vrne, se odločitev začasno ne shrani. Povezava do zasebnega vizualnega kataloga in arhivski ID omogočata pregled arhivskih gradiv. Za ogled celotnih izvornih arhivskih videov uporabi zasebni izvorni ZIP. Izvoz arhivskih medijev v Publisher potrebuje datoteko v mapi ustreznega dogodka.

Prvi namestitveni preizkus izvedi z dovoljenim in nedovoljenim računom ter poskusi shraniti odločitev v dveh zavihkih hkrati. Overi predvajanje v Driveu na telefonu in namizju. Preveri, da sta po izvozu navedena samo pravilna datoteka in ciljni kanal.

## Priprava na Windows

1. Odpri dogodek, preveri odobritve po kanalih in izvozi JSON za Publisher. Iz obstoječega zasebnega Drivea prenesi odobrene datoteke ali uporabi lokalno sinhronizirano mapo. Imena morajo ustrezati izvozu.
2. V sistemu z Node.js 20+ in FFmpeg/FFprobe na poti zaženi:

   ```powershell
   node publisher/prepare.mjs path-to-export.json path-to-private-media path-to-new-output --social
   ```

3. Odpri zasebni lokalni `preview.html` in preveri opozorila v `plan.json`. Izvorni video do 29,9 sekunde ohrani svojo dolžino do natančnosti izvoza. Od 29,9 do manj kot 45 sekund pripravi en odsek do 29,9 sekunde. Od 45 do 59,8 sekunde pripravi dva odseka, pri daljših pa predlaga po en odsek iz vsake polovice. Story in Reel uporabljata isti izvoz, kjer sta oba odobrena. Logotip je spodaj v varnem območju. Originalni zvok v promociji uporabi samo ob izrecni potrditvi v Centru. Izbrane odseke naloži v zasebno mapo `YYYY-MM-DD_Promo` za pregled celotne slike, zvoka, logotipa, pravic in prisotnosti otrok. Odobritev promocije velja za pregledano datoteko in njeno kontrolno vsoto. Posnetki v `facebook/` ohranijo izvorne bajte in vrstni red iz paketa. Galerija dobi celotne odobrene posnetke. Pri skupni Facebook objavi v osebnem profilu izberi vse datoteke iz `facebook/` v eni objavi in prilepi `caption.txt`. Po dejanski objavi zabeleži permalink in uporabi Facebookovo delitev na DJ Arwenn stran.
4. Odobrene posamezne Storyje in Reelse iz zasebne mape dodaj v uradni Metricool Planner. Pred načrtovanjem preveri evidenco in Planner za isti dogodek, format in termin. Zabeleži Metricool ID za vsak kanal. Center s tem ID-jem bere stanje prek uradnega API-ja. Za potrditev dejanske objave zahteva ustrezno stanje in povezavo. Če API dostop na obstoječem paketu ni na voljo, ročno zabeleži že preverjeno povezavo. Highlights dodaj v Instagramu po objavi in zabeleži povezavo.
5. Spletne odobritve potujejo v ločeni postopek galerije, ki preveri medijski ID, odobritev in trenutno kvoto.

Facebook profil in delitev se vodita kot po en vnos na dogodek. Samodejna priprava ustvari zasebni paket. Uporabnik dokonča glavno mešano objavo v Facebookovem uporabniškem vmesniku. Za Storyje in Reelse se zaporedna številka vodi po kanalu in formatu, enaki ID-ji ali povezave se zavrnejo. Uporabi aplikacijo za vnose, da veljajo preverjanja. Nastavitev Metricoola zavestno omogoča branje stanja. Nova načrtovanja in nalaganje medijev potekajo prek uradnega uporabniškega vmesnika in lahko uporabljajo zasebne lokalne datoteke. Uradni API za prenos na podlagi URL zahteva javno dostopne povezave.

Pri napaki najprej osveži stanje starega Metricool vnosa in preveri ročno objavo na platformi. Če objava že obstaja, evidentiraj njeno povezavo. Če je kanal res neuspešen, načrtuj poskus samo za ta kanal in na istem mestu v evidenci zabeleži novi enokanalni Metricool ID. Evidenca ohrani prejšnje poskuse. Osnutek, načrtovanje, neuspeh in dejanska objava imajo ločena stanja.

## Razvojni testi

Za pravila izbire odsekov, kontrolne vsote in pripravo paketa zaženi `node --test publisher/*.test.mjs`. Namestitev z Google računi, predvajanje v Driveu in preverjanje Metricool stanja so ločeni integracijski preizkusi.

Viri omejitev: [Metricool — formati in omejitve](https://help.metricool.com/publishing-requirements-for-images-and-videos-from-metricool-vfc8n), [Metricool — API](https://help.metricool.com/basic-guide-for-api-integration-r97af), [Metricool — omejitve Meta API-ja](https://help.metricool.com/api-limitations-per-social-network-n7zlr).

## Zasebna priprava iz Control Centra na Windows

V zavihku Review Center izberi shranjeni dogodek, pripravi paket »Za montažo« in prenesi izvirnike s ponujenimi imeni. V računalniku z Node.js 20+ ter FFmpeg in FFprobe na poti zaženi:

```powershell
node publisher/control-center.mjs C:\Arwenn\intake.json C:\Arwenn\originali C:\Arwenn\pregled
```

Izhodna mapa mora biti nova in zunaj repozitorija ter mape izvirnikov. Orodje izmeri trajanja, preveri SHA-256, nato uporabi obstoječi Publisher za Story in Reel. Rezultat odpri v `preview.html`. Gre za zasebne kandidate, ki čakajo na pregled. Ob prekinitvi ponovi z istim paketom in novo izhodno mapo, če je bila prejšnja že dokončana. Računalnik mora biti med pripravo vključen. Prenos paketa in zagon na računalniku sta ročna. Ta korak ne spreminja galerijskih odobritev ali urnika objav.

## Zasebni montažni izvajalec Control Centra

`node publisher/studio-runner.mjs` uporablja obstoječi Publisher za video, lokalni FFmpeg za zmerno korekcijo fotografij in FFprobe za tehnično analizo. Potrebuje Node.js 20 ali novejši ter `ffmpeg` in `ffprobe` v sistemski poti. Prek zasebne čakalne vrste prevzame opravilo, preveri SHA-256 izvirnika in vrne tehnično preverjene izpeljanke za ročni pregled. Svetlost in ostrina sta tehnična približka. Zasebnost, prisotnost otrok, pravice do zvoka in ustreznost kadra se preverijo pred odobritvijo.

Pred nastavitvijo na Windows morata biti nameščena združljiva različica Centra in namenski strežniški ključ. Procesu posreduj `ARWENN_SITES_SERVICE_TOKEN` in `ARWENN_STUDIO_RUNNER_KEY` prek zaščitene konfiguracije Windows računa. Skrivnosti ne sodijo v repozitorij, ukazno vrstico, argumente načrtovanega opravila ali dnevnik. Za reden zagon uporabi Windows Task Scheduler ob prijavi in vključi ponovni zagon ob napaki. Opravila počakajo, ko je računalnik ugasnjen, v spanju ali brez povezave. Izvajalec uporablja mapo začasnih datotek in svojo delovno kopijo odstrani po zaključku običajnega izvajanja tudi ob napaki. Ob nasilni prekinitvi procesa lahko mapa ostane za ročni pregled.

`node --test publisher/studio-runner.test.mjs` z namenskim gradivom preveri pot od sprejetega opravila do fotografije oziroma videoizpeljanke in zavrnitev izvirnika brez veljavne kontrolne vsote.

### Windows 10

Razširi kopijo te veje v stalno uporabniško mapo. Potrebuješ Node.js 20+ in FFmpeg z orodjem FFprobe v `PATH`. Zaženi ukaze iz korena projekta v Windows PowerShellu 5.1.

- `powershell -NoProfile -File .\publisher\studio-windows.ps1 -Action Pair` izpiše javni ključ za povezavo. Posreduj samo vrstico `ARWENN-PAIR1:`. Namestitev z `-Action Install -UsePairingCode` sprejme ločeno dostavljen, šifriran paket. Zasebni ključ in prijavni vrednosti sta zaščiteni z Windows DPAPI za trenutnega uporabnika. Če vrednosti že imaš prek varne poti, `-Action Install` uporabi dva skrita poziva.
- Opravilo `DJ Arwenn Studio` se takoj zažene v ozadju in se zaganja ob prijavi v Windows. Uporablja omejen uporabniški račun, prioriteto Below Normal in največ eno sočasno opravilo. Ob ponovni namestitvi nove različice ustavi staro opravilo pred posodobitvijo datotek. Lokalni dnevnik je v `%LOCALAPPDATA%\DJ Arwenn Studio\runner.log`.
- Način preklopi z `powershell -NoProfile -File .\publisher\studio-windows.ps1 -Action Mode -Mode Gaming`. **Gaming** nadaljuje montažo z eno nitjo kodiranja in eno nitjo filtra. **Pause** ustavi prevzem novih opravil. **Balanced** je privzet in omeji niti kodiranja na dve in niti filtra na eno. **Turbo** uporablja do štiri niti kodiranja in dve niti filtra. Zaznan proces LOTRO za naslednje opravilo samodejno uporabi lažji profil Gaming. Izbrani Pause ima prednost. Že začeti izvoz se dokonča po prvotnih nastavitvah. Med daljšim Pause ga Center označi kot nedosegljivega, opravila pa ostanejo v vrsti.
- Primerjava deluje iz **ločene kopije repozitorija**. Obstoječe namestitve ali povezave izvajalca pri tem ne spreminjaj. Uporabi isti testni video in enake nastavitve LOTRO. Najprej zajemi meritev brez igre, nato med igranjem. Med merjenjem naj produkcijski izvajalec nima drugega aktivnega opravila.
- Za CPU in NVENC v istem teku uporabi `powershell -NoProfile -File .\publisher\studio-windows.ps1 -Action Benchmark -InputVideo "C:\pot\test.mp4" -EnableNvenc`. Primerjava uporablja prioriteto Below Normal in po eno nit iz profila Gaming. Ukaz Benchmark ne spreminja nastavitev izvajalca. Rezultati vsebujejo trajanje, uporabljeni kodirnik, velikost, SSIM proti CPU izvozu in zasebne video predoglede, če oba izvoza uspeta.
- Izbirni `-Headroom` preizkusi strožjo omejitev dekodiranja in razpoložljivih procesorskih jeder. Ob visoki sistemski obremenitvi in zaznanem LOTRO za naslednji podproces uporabi eno logično jedro ter po padcu obremenitve obnovi največ dve. Gre za razvojno nastavitev benchmarka. Že delujoči podproces se ne ustavlja.
- CSV in JSON zabeležita sistemski CPU, RAM, GPU, kodirnik GPU in VRAM, kadar so podatki na voljo. JSON prikaže število veljavnih vzorcev, povprečje, 95. percentil in maksimum za čas vsakega izvoza. CSV zabeleži, ali je LOTRO pri posameznem vzorcu tekel. Zabeleži še opažene zamrznitve igre. Če metrika manjka, njen razlog poišči v priloženem dnevniku meritev. SSIM dopolni vizualni pregled enakih odsekov.

Za primerjavo na Windows z ločenim FFmpeg ter pripravo in povrnitev nastavitev kodirnika glej [navodila za izvajalca](operations.md#ločena-primerjava-nvenc-na-temnem-posnetku-nastopa).

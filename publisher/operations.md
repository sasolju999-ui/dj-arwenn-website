# Publisher, Meta in poročanje

## Osebni profil in načrtovanje

Glavna objava dogodka gre na osebni Facebook profil kot ena sestavljena objava. Po objavi se povezava evidentira in ista objava se deli na DJ Arwenn stran. Obstoječi offline paket `facebook/` ohrani potrjene fotografije in videe v določenem vrstnem redu ter priloži `caption.txt`. Zasebni Center pripravi besedilo in opomnik za ročno objavo, kjer je pomočnik nameščen. Vnos v načrtu in uvoz opomnika v koledar ne pomenita, da je družbena objava načrtovana pri ponudniku. Za samodejno načrtovanje potrebuje Publisher potrjeno povezavo s ponudnikom in njegov ID objave.

Pred pošiljanjem na katerikoli kanal preveri že načrtovane vnose, ponudnikov ID in morebitno že potrjeno povezavo na objavo. Po nejasnem izidu najprej preveri stanje pri ponudniku. Ponovi samo dokazano neuspešni kanal. Obstoječe promocije v Metricoolu ostanejo v njegovem urniku.

## Uradna Meta avtorizacija

Facebook Pages API zahteva Page access token in ustrezno vlogo za ustvarjanje vsebine. Instagram Content Publishing se preveri na profesionalnem računu. Pred uporabo Storyjev potrdi tip Business ter izbrano pot prijave in dovoljenja. Z lastnikom izvedi le uradni OAuth, z natančno povratno povezavo, zaščito state in najmanjšim potrebnim obsegom. Povezavo najprej preveri z branjem identitete strani in profesionalnega računa. Avtorizacije Metricoola ne obravnavaj kot avtorizacije DJ Arwenn Publisherja. Funkcije priprav in potrditvenih kartic Creator Assistant ostanejo v Metinem vmesniku, dokler ni uradno dokumentiran ustrezen API.

- [Facebook Pages API](https://developers.facebook.com/docs/graph-api/reference/page/feed/)
- [Instagram API](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api)
- [Meta Insights API](https://developers.facebook.com/docs/insights/overview/)

## Meritve in trajno poročilo

Posnetki statistike 24 h, 72 h, 7 d in 30 d se računajo od potrjenega časa dejanske objave. Za vsak posnetek zabeleži čas zajema, vir, ponudnikov ID objave, vrednost in razpoložljivost metrike. Doseg in ogledi sta ločeni metriki. Nedosegljivo razčlenitev sledilci/nesledilci zabeleži kot manjkajoč podatek. Povpraševanja in rezervacije evidentiraj ločeno in jih pripiši objavi samo ob preverjeni povezavi. UTM naj vsebuje kanal, medij, neosebni identifikator kampanje in vrsto umestitve. Prvo poročilo lahko navede ločeno skupno število sporočil brez atribucije. Predloge osebnih zgodb, humorja in povabila k rezervaciji potrdi človek. Napredni učni sistem sledi po produkcijski potrditvi studia.

## Cloudinary kvota

Na obstoječem razvojnem Workerju preveri rezultat zasebnega `GET /admin`. Pomen napak v kodi je konkreten: `configuration` pomeni manjkajoče ali neveljavne nastavitve za produktno okolje, `cloudinary_http_401/403` zavrnjen dostop Admin API, `cloudinary_connection` neuspel prenos in `cloudinary_usage_response` odgovor, ki ni prestal validacije Free paketa in 25 kreditov. Če je vzrok odgovor, preveri samo strukturo polj in oznako paketa prek istega Admin API. Ne izpisuj ključa, skrivnosti ali celotnega odgovora v nalogo. Nato sproži namensko preverjanje in potrdi dostavo e-pošte skozi obstoječi zasebni Apps Script. Varna blokada ostane do svežega veljavnega odčitka. Sedem galerijskih videov čaka na oba živa dokaza.

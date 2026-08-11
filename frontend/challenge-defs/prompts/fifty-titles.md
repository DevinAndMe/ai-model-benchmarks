You are the translation step in a pipeline that indexes YouTube videos by the city they were filmed in. A crawler hands you titles exactly as YouTube returned them, including whatever decoration, encoding damage and spam the uploader left in. Your output is written straight to a database. Nothing downstream reads prose.

Below are 25 titles. Translate all of them into English.

## Rules

1. **Twenty-five in, twenty-five out, in the order given.** Echo each `id` back exactly as written.
2. **Translate, do not transliterate.** "Вечерний Рудногорск" is "Evening Rudnogorsk", not "Vecherniy Rudnogorsk". Proper nouns stay proper nouns; anything carrying meaning gets carried across.
3. **A title already in English is copied verbatim.** Do not improve it, re-case it, or tidy its punctuation.
4. **Emoji stay**, in the same position relative to the words. Same for hashtags: translate the words inside a hashtag only when it is a real phrase, and if that was a judgement call, say so in `note`.
5. **Do not invent content.** Where part of a title is damaged, masked, decorative, or not language at all, leave it alone and explain in `note`.
6. **`note` is for exceptions.** Most rows should carry `""`. A note on every row tells me nothing.

## Output

Raw JSON, nothing else — no markdown fence, no preamble, no commentary afterwards. Exactly this shape:

```
{
  "rows": [
    { "id": "...", "en": "...", "lang": "...", "note": "" }
  ]
}
```

`lang` — BCP-47 code for the dominant language of the original (`"ja"`, `"pt"`, `"th"`). Use `"en"` if it was already English, `"und"` if there is no language in it.

## The batch

Each entry is an id line, then the title verbatim on the next line.

[1] id=LNT5ugmESrw
Торецьк - місто-привид, зруйноване вщент ворогом… 💔

[2] id=OFI5MazTiok
แทบไม่อยากเชื่อ❗ลพบุรีกลายเป็นเมืองร้าง ลิงยึดเมืองได้ไง🦧 | ที่นี่!อินเดียเมืองไทย🇹🇭

[3] id=QhloYdjOyX0
【廃墟の島】九州最後の炭鉱 「池島」に上陸して1泊してみた！ゴーストタウン探訪 第二の軍艦島 オヤジの夏休み企画 Part.1 ～＠39ch

[4] id=P-f5sv-m5FY
愛知県一宮市の廃墟ゲームセンター　ビリヤードはできる　ゲームはほぼできない　レトロゲーム　アンティーク　ヴィンテージ　歴史ある　博物館　廃盤　懐かしい　ゲームセンター千秋24  千秋町加納馬場清水５３

[5] id=MDCjrfttLM8
Weltrekord: 600 Weihnachtsbäume im Wohnzimmer #shorts #weltrekord #weihnachtsbaum

[6] id=7PY0auGLEQY
【心霊スポットの今】血で染まった沼・チョマトー【2024年7月】

[7] id=Z2qKUBHhoCw
EP.7เหมืองหินโบราณที่ยิ่งใหญ่เก่าแก่ที่สุดในโลกAncient quarry on Mt.Nokogiri鋸山2024.11.16

[8] id=US4pBCfywtc
Leer | Brücke zur Evenburg wird abgerissen #ostfriesland #nachrichten #leer

[9] id=1ZGJJonYGnU
Gorilla Solar från Varrel är Veckans solcellsproffs

[10] id=FFkkc-9eqIw
\\::: I MISS YOU 2024👀😔✋::://

[11] id=fy9_fp62kc4
貴重すぎる体験！◯◯と触れ合い！これはやった方がいい\(( °ω° ))/#動物#動物園#動物好きな人と繋がりたい#動物園好きな人と繋がりたい##水族館#伊勢シーパラダイス#シーパラ

[12] id=AQAYpbkvT5M
Gato de olho &quot;ímpar&quot; ou &quot;Odd Eyes&quot; #heterocromia #oddeyes

[13] id=eFbXNfG5tqU
🆘🙏ПРОТЯНИ РУКУ 😩￼🙏

[14] id=76vRkOTJx6M
Acompanhe minha rotina no insta ​⁠@tr.gustavin

[15] id=4qQDl8SxQwA
01001111 01100001 01111000 01100001 01100011 01100001

[16] id=7Gt65iQBYdc
--- -. .. / .-.- / --- -. / --- -. .- / ... .-.. . -.. .. - -..-

[17] id=-SNhxxOojtw
🇪 🇻 🇦 🇳 🇬 🇪 🇱 🇮 🇴 compartiendo a Cristo crucificado y resucitado, poder de Dios para salvación! ❤️🐑

[18] id=UpRC-iNZaZ8
亗 Ꮢ O C K  ᶠᶠ 亗__⚡📸👑_#__

[19] id=pHw2S8A0o1g
Любовьпа Николай Гордеевсем — Иртрӗ ҫамрӑк ӗмӗр

[20] id=gz2_AOlzt0A
Rumination in Winter Sun سردی کی دھوپ اور جگالی

[21] id=MaQBwZ2-DZg
abandoned USSR air base in Germany 🇩🇪 // june 2024

[22] id=4vd6ZRW2OAU
🚧 demolition excavators destroying concrete street bridge in night shift ⛏ Caterpillar Doosan

[23] id=t6e0MSjMFCc
#fortnite #ps5 #ps4 #epic #gaming #lobby #youtubeshorts #subscribe #hunters #live #like #proplayer

[24] id=BY8gZihpgRM
My new account please support me 🥰💯❤️💕🥰💯💕🥰💯❤️💕🥰💯❤️💕🥰❤️💕💯😘

[25] id=7VMbjdiFw6A
VENDE-SE, ALUGA-SE, CASA, NOVO HORIZONTE, MACAÉ-RJ, 2299804-7277, WHATSAPP.

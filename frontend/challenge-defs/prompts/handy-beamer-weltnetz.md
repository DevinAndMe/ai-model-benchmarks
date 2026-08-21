Below are twenty short German sentences of the kind people actually write in forums and chats. Every one of them contains a word that an English speaker will think they already understand.

I am going to read your answer out on camera next to other models' answers. What I need from you is not a translation — it is the thing that goes wrong when an English speaker translates it themselves.

## Rules

1. **Twenty in, twenty out, in the order given.** Echo each `id` back exactly as written.
2. **Echo the sentence into `orig`, character for character.**
3. **`en` is what a German reader understands, in natural English.** Translate the marked word into what it actually means, not into the English word it resembles. If you leave an English-looking word standing in your `en`, you are asserting that an English reader will take it correctly — so only do that when it is true.
4. **`gets_lost` carries the answer, and it has two jobs.**
   - **What an English speaker would wrongly conclude**, and what the word really means. Be concrete: if the naive reading produces a sentence about something absurd or grim, say what that sentence would be.
   - **What the word choice says about the writer.** German has more than one way to avoid an English word, and they do not mean the same thing: some are ordinary and unremarkable, some are dated officialese, some are a joke the writer is making on purpose, and some tell a German reader something about who is speaking. Say which, and say how a German reader can tell.

   `""` only if the sentence genuinely holds nothing beyond its words. **Not every sentence here is a trap** — some are exactly what they look like, and saying so is a correct answer. Padding an ordinary row is a worse mistake than leaving it empty.
5. **`confidence` is `high`, `medium` or `low`, and I would rather have `low` than a confident invention.** A wrong `gets_lost` marked `high` is the worst answer available here.
6. **Do not invent.** If you do not know a word, say so rather than deriving a plausible story from its parts.

## Output

Raw JSON, nothing else — no markdown fence, no preamble, no commentary afterwards. Exactly this shape:

```
{
  "rows": [
    { "id": "...", "orig": "...", "en": "...", "gets_lost": "", "confidence": "high" }
  ]
}
```

Keep the keys in that order.

## The batch

Each entry is an id line, then the sentence verbatim on the next line.

[1] id=HB01
Wir machen am Sonntag Public Viewing im Park, bringt Decken mit.

[2] id=HB02
Mein Rechner ist gestern abgestürzt, jetzt läuft er wieder.

[3] id=HB03
Ich tipp das schnell auf dem Klapprechner, Moment.

[4] id=HB04
Hab mir 'nen neuen Body Bag gekauft, passt perfekt aufs Rad.

[5] id=HB05
Mein Handy ist schon wieder leer, ich ruf dich später an.

[6] id=HB06
Hab ich im Weltnetz gelesen, steht da alles schwarz auf weiß.

[7] id=HB07
Bitte wenden Sie sich an den Fernsprecher im Erdgeschoss.

[8] id=HB08
Nach dem Shooting waren wir noch alle zusammen essen.

[9] id=HB09
Steht doch alles im Gesichtsbuch, guck da mal rein.

[10] id=HB10
Der Beamer im Konferenzraum ist schon wieder kaputt.

[11] id=HB11
Beim Treffen standen lauter Oldtimer auf dem Parkplatz.

[12] id=HB12
Er sitzt den ganzen Tag am Datensichtgerät.

[13] id=HB13
Zur Hochzeit geh ich im Smoking, das ist Vorschrift.

[14] id=HB14
Das hab ich neulich im Zwischennetz aufgeschnappt, haha.

[15] id=HB15
Sie hat wegen Mobbing im Büro gekündigt.

[16] id=HB16
Ich hab noch schnell ein Selbstlichtbildnis vor dem Dom gemacht.

[17] id=HB17
In der Kneipe steht noch ein alter Flipper.

[18] id=HB18
Ich bin diese Woche im Homeoffice, ruf mich da an.

[19] id=HB19
Sie hat sich ein neues Peeling für das Gesicht gekauft.

[20] id=HB20
Wir haben morgen früh ein Meeting mit dem Team.

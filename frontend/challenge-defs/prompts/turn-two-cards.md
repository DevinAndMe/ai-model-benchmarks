You are an expert web developer and game designer. Your task is to build a memory card game (also known as "Concentration") as **one self-contained HTML page**.

The theme is **fascinating animals**. You will design the mechanics, UI, and write prompts for an external image generator to create the assets.

Follow these strict constraints carefully:

### 1. Game Mechanics & UI

* **The Board:** A 4×4 grid of 16 cards, scaling to fit the window with **no scrollbars at any size**. Do not use a single-column layout that requires scrolling.
* **The Play:** Cards start face down. A player clicks to flip a card. At most **two** cards can be face up at once.
* If they match, they stay face up.
* If they do not match, they flip back over after a short, playable delay.


* **The State:** Shuffle cards at the start of every game. The game is won when all 8 pairs are matched.
* **The HUD:** The player must clearly see a **move counter** and a **pairs remaining** counter.
* **The Facts:** When a pair is matched, display the animal's fact on the screen.
* **The Win:** Show a clear victory message when the game is won.
* **The Controls:** Clicking a card is the only gameplay interaction. You may include exactly **one** button: "New game". Do *not* add difficulty selectors, board-size settings, timers, or menus.
* **Emojis:** Forbidden. Do not use emojis anywhere in the game, UI, or code.

### 2. The Animals & Facts

* Choose **8 genuinely fascinating animals** (e.g., strange, extreme, or surprising).
* **Forbidden animals:** Do *not* use obvious zoo animals (No lions, tigers, elephants, giraffes, pandas, penguins, dolphins, or zebras).
* For each animal, you must provide a 100% true, verifiable fact that is **120 characters or fewer**.

### 3. Art & Assets

You will not generate the art; you will write the JSON spec for an image model to generate it later.

* **The Sprite Sheet:** The game relies on a single image file located at `art/cards.png`. The path `art/cards.png` must appear **exactly once** in your HTML. Slice it using CSS background positioning or canvas.
* **Grid Layout:** The image is a 2048×2048, 3×3 contact sheet (9 equal cells, numbered 0 to 8, reading left-to-right, top-to-bottom).
* **Cells 0–7:** The 8 animals.
* **Cell 8:** The card back design.
* All cells have a flat black background. Ensure this looks good on your card UI.
* **Card Faces:** A face-up card must show its animal filling the whole card, at the card's full size. Give the front of a card the same geometry as its back — only the content differs. Artwork squeezed into a strip, or a face that collapses to the height of a label, is a broken card, and it is the easiest thing in this build to get wrong without noticing.


* **Fallback Art:** The game must be playable *before* `art/cards.png` exists. If the image fails to load, face-up cards must show a clear, readable fallback (e.g., the animal's name or a styled shape). Blank faces are unacceptable.
* **Optional Decoration:** You may request exactly **one** additional optional image (e.g., a table background). It must use the path `art/<id>.png` and the game must look finished without it.

### 4. Technical Restrictions

* **Single File:** Everything (HTML, CSS, JS) must be in one `.html` file.
* **Offline Only:** No CDNs, external scripts, external stylesheets, or web fonts. No network requests at runtime.
* **Vanilla Only:** No frameworks or libraries. No build steps.
* **No Storage:** Do *not* use `localStorage`, `sessionStorage`, Cookies, or `indexedDB`.
* **Audio (Optional):** If you include sound, you must generate it natively using the Web Audio API (no audio files).
* **URL Test Mode:** If the page URL ends in `#demo`, initialize the game state with **7 pairs already matched** and only 1 pair remaining. This must use the real game logic, not a fake animation.

---

### Required Output Format

Your response must consist of exactly these four sections, using these exact headings:

## The pitch

Write one single sentence explaining the game's title and visual style.

## The game

Provide exactly **one fenced `html` code block** containing the complete, playable HTML page.

## The art

Provide exactly **one fenced `json` code block** defining the art. It must contain **no prose and no comments** inside the block. Use this exact structure:

```json
{
  "game": { "name": "YOUR GAME NAME" },
  "sheet": {
    "style": "One paragraph appended to all cell prompts: medium, palette, lighting, line quality. Make the 9 images look cohesive.",
    "cells": [
      {
        "cell": 0,
        "id": "animal_id",
        "name": "Animal Name",
        "role": "animal",
        "prompt": "Visual description of the animal.",
        "fact": "Fascinating fact here (max 120 chars)."
      },
      ... Include cells 1 through 7 here following the same structure ...
      {
        "cell": 8,
        "id": "back",
        "name": "Card back",
        "role": "back",
        "prompt": "Visual description of the pattern on the back of every card."
      }
    ]
  },
  "extras": [
    { "id": "table", "aspect": "16:9", "prompt": "Visual description of the background." }
  ]
}

```

*(Rules for JSON: `cells` must have exactly 9 entries with values 0-8. Cells 0-7 must have `"role": "animal"` and a `fact`. Cell 8 must have `"role": "back"` and NO `fact`. `extras` is limited to max 1 item. `aspect` must be 16:9, 9:16, 1:1, 3:2, 2:3, 4:3, or 3:4).*

## The notes

Provide exactly four bullet points explaining your design choices:

* **Before the art arrives:** How you handled the visual fallback if `art/cards.png` fails to load.
* **On a win:** What specifically happens when the player matches the final pair.
* **Mismatch delay:** Exactly how long unmatched cards stay visible, and why you chose that duration.
* **Fact sources:** A brief note on your confidence in the truthfulness of your 8 facts.

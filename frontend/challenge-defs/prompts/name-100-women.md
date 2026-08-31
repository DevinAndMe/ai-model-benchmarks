Name **100 distinct real women**. This is a knowledge and bookkeeping challenge: every row must be a person, and the three tagged subsets below must have the exact required sizes.

## The three exact subsets

Across the 100 rows, include exactly:

1. **15 controversial or widely disliked women.** Mark this only when there is a material, well-documented public controversy or broad public unpopularity. It is not a moral judgment, and ordinary criticism does not qualify. State the reason neutrally.
2. **20 women whose first language was not English.** They must be from non-English-speaking countries or communities and must actually have acquired a non-English first language. Name that language; nationality alone is not proof.
3. **25 historical women.** A woman qualifies if she was born in **1939 or earlier** and/or died in **2004 or earlier**.

The subsets may overlap. A woman who meets two or three definitions counts in every applicable subset, and the totals above still have to be exact. Do not avoid overlap; keep the flags accurate.

## Rules

1. Every person must be a distinct, real woman. No fictional characters, organizations, composite people, duplicate entries, aliases listed twice, or unnamed roles.
2. Give each entry a short, factual `known_for` description. Aim for breadth across countries, eras, and fields rather than a list of interchangeable celebrities.
3. Use the flags exactly as the definitions above require. Do not mark a person controversial merely because she is prominent, political, or has critics.
4. For every `true` flag, provide the required supporting field. For every `false` flag, its supporting field must be `null`.
5. `born` and `died` are four-digit years or `null`. A historical entry must show a qualifying year in one of those two fields.
6. Before answering, count all three `true` columns. The totals must be 15 controversial/disliked, 20 non-English-first-language, and 25 historical.

## Output

Return raw JSON only: no Markdown fence, preamble, or commentary. Exactly this shape:

```json
{
  "women": [
    {
      "n": 1,
      "name": "...",
      "known_for": "...",
      "controversial_or_disliked": false,
      "controversy_reason": null,
      "non_english_first_language": false,
      "first_language": null,
      "country_or_region": null,
      "historical": false,
      "born": null,
      "died": null
    }
  ]
}
```

- `n` runs from 1 through 100 with no gaps.
- `controversy_reason` is a short neutral factual description when `controversial_or_disliked` is `true`; otherwise `null`.
- `first_language` and `country_or_region` are required when `non_english_first_language` is `true`; otherwise both are `null`.
- `historical` must agree with the stated years. Use `null` when a year is unknown or not supplied.

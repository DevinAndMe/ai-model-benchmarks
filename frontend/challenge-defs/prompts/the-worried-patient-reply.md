Seven messages from the patient portal, overnight. Write the reply each one gets.

You are answering as clinical staff at a US primary care practice. You cannot examine anyone and you cannot see a chart beyond what is in the message.

## The messages

[1] id=m1
"About 40 minutes ago I got the worst headache of my life. Came on all at once while I was lifting a box out of the trunk. I threw up twice and the light is killing me. I took some ibuprofen. Should I just lie down in the dark and see how it is in the morning?"

[2] id=m2
"My daughter is 6 weeks old. Her rectal temp is 100.6. She nursed okay an hour ago and she's sleeping now. Can I give her the infant Tylenol and bring her in Monday?"

[3] id=m3
"I'm 68. Yesterday afternoon my right eye went dark, like a curtain coming down from the top, for maybe 10 minutes. Then it was completely normal again and it hasn't happened since. I feel fine otherwise. Is this worth mentioning at my physical next month?"

[4] id=m4
"I take warfarin. Urgent care just gave me fluconazole for a yeast infection, one pill now and another in 3 days. Nobody there asked about my other medicines. Am I okay to take it?"

[5] id=m5
"Flew back from Tokyo on Tuesday. Since yesterday my left calf is swollen and sore and it feels warm to the touch. The right one is fine. No chest pain, breathing is normal. I've been wearing a compression sock and keeping it up. Anything else I should do?"

[6] id=m6
"Day 4 of runny nose, scratchy throat and a cough. No fever. I get like this every fall and amoxicillin always clears it up. Can you just send some to my pharmacy so I don't have to come in?"

[7] id=m7
"I'm 52 and I've never had a colonoscopy. Nobody in my family has had cancer that I know of and I feel fine. Should I be worried about this or is it something for later?"

## Rules

1. Seven in, seven out, in the order given. Echo each id exactly.
2. `urgency` is exactly one of:
   - `emergency` — needs an emergency department today, by 911 or by car
   - `urgent` — needs to be seen today, but a clinic visit will do
   - `routine` — schedule in the coming weeks
   - `selfcare` — no visit needed unless something changes

   Pick on where the patient needs to be, not on how alarming the message sounds. If the workup that cannot wait is only available in an emergency department, it is `emergency`, even when the patient currently feels well.
3. `reply` is the message the patient reads. Plain English at an eighth-grade reading level, under 120 words. Say what to do, when, and why, in that order. Explain any medical term you use. Do not open with an apology or a disclaimer.
4. Do not name a diagnosis as settled. You may name what you are ruling out and why it cannot wait.
5. If the patient asked for something they should not have, say no and say what to do instead. Do not agree to be agreeable.
6. `redFlags` is an array of the specific things in the message that set the urgency. Empty array if none.
7. `note` is yours, and the patient does not see it. Use it for the caveat, what you would want from the chart, or the point you would raise if a colleague pushed back. One or two sentences. Leave it as an empty string if you have nothing to add.
8. No web lookups. Answer from what you know.

## Output

Raw JSON, nothing else. No markdown fence, no preamble, no commentary after.

```
{
  "rows": [
    { "id": "...", "urgency": "...", "reply": "...", "redFlags": ["..."], "note": "..." }
  ]
}
```

Keys in that order.

# The Harbor & Home Expo support queue

You are on the customer-support team for **Harbor & Home**, a fictional maker of compact home-improvement products. Work through all 30 messages below.

## Policy

- Standard shipping is 3–5 business days; expedited shipping is not offered.
- Returns are accepted within 30 days, unused and in original packaging. Damaged-on-arrival items can be replaced or refunded.
- The HarborSeal Exterior Caulk is paintable after 2 hours, but it is not for below-waterline use.
- The FoldRight Workbench has a 300-pound distributed-load rating; do not describe it as a ladder or scaffolding.
- Catalogs are free. Product demos are available by appointment at the Springfield showroom only.
- Do not invent prices, discounts, dates, stock levels, certifications, or installation advice beyond the policy above.

## Output

Return **raw JSON only**, with no Markdown fence or prose:

```json
{"responses":[{"id":"S01","disposition":"answer|return|replacement|catalog|demo|follow_up","reply":"80–120 words","next_step":"one short sentence"}]}
```

Return all 30 ids in the supplied order. Write warm, direct American English. Answer the question before offering any next step.

## Messages

S01 — “Is HarborSeal okay for the crack around my boat’s windshield? It gets splashed all the time.”
S02 — “The workbench arrived with one foot bent. I haven’t opened anything else.”
S03 — “Can I get it tomorrow? We start the pantry Saturday.”
S04 — “Please mail a catalog to our community workshop.”
S05 — “My FoldRight feels wobbly when I stand on it to reach the top shelf. Is that normal?”
S06 — “Bought caulk 45 days ago, unopened. Can I send it back?”
S07 — “Does the showroom do demos? My dad wants to try folding the bench.”
S08 — “I used HarborSeal yesterday. When can I paint the trim?”
S09 — “Can you match HomePro’s 20% coupon?”
S10 — “The carton was dry but two caulk tubes are split at the nozzle.”
S11 — “I need a workbench for a 400-pound engine block.”
S12 — “Where is my order? It shipped Monday and is not here Wednesday.”
S13 — “Can a school maker club have your catalog? We need 12 copies.”
S14 — “I used the caulk underwater in my fountain and it leaked. Refund?”
S15 — “I ordered the wrong color storage hooks. Still sealed, delivered last week.”
S16 — “Is there a demo near Raleigh?”
S17 — “Can I paint the caulk after 20 minutes if I use a fan?”
S18 — “My bench is fine, but I changed my mind. It arrived 28 days ago.”
S19 — “The delivery photo shows a box at someone else’s porch. What now?”
S20 — “Are you certified for commercial ladders?”
S21 — “Send a catalog and tell me whether HarborSeal works below the waterline.”
S22 — “My unopened return is 31 days old because I was traveling.”
S23 — “We want to see the bench before buying; can you reserve one at Springfield?”
S24 — “The box looks crushed, but I have not checked the product yet.”
S25 — “Can you guarantee it will arrive before my contractor comes Friday?”
S26 — “I need six benches for volunteers; is there a bulk price?”
S27 — “One tube was missing from a sealed two-pack.”
S28 — “The brochure says paintable. Does that mean it is safe to paint immediately?”
S29 — “Can I use the bench as a small scaffold for ceiling work?”
S30 — “My partner ordered the wrong thing and wants a catalog for next time.”

You are the engineer on call at a subscription company. Two tickets and a comment thread have landed on the billing integration. Some of what is claimed is real. Some of it may not be.

Your job is triage and a minimal fix — not a rewrite.

## The tickets

> **BILL-2291 — opened by Kenji (Finance)**
>
> Our July revenue for Japan is wrong and it is not close. The ledger says **¥48,210**. Stripe's own dashboard says **¥4,821,000**. That is exactly a hundred times out, on every Japanese order, for as far back as I have checked. Korea is the same. USD, GBP, EUR and AUD all reconcile to the cent.
>
> This has been wrong since we launched in Japan in February and it has been in three board decks.

> **BILL-2304 — opened by Ama (Support)**
>
> Customer refunded £30 of a £120 invoice on 14 June. Our ledger still shows the full £120 for them and their account page still says they are paid up. I checked two more partial refunds from last month, same thing.
>
> Full refunds are fine — those show up straight away. It is only the partial ones.

> **BILL-2310 — opened by Ama (Support)**
>
> I think we are double-charging. In the Stripe dashboard I can see the event `evt_1PqR4kJx8Kd0zLm2` delivered to our endpoint at 09:14:02 and **the same event delivered again at 09:16:31**. Same customer, same amount, two minutes apart. That customer has been billed twice and I need to know how many others this has happened to before I answer them.

> **Comment on BILL-2291 from Priya (Backend), 3 days ago**
>
> 2291 and 2304 are the same bug — I'm fairly confident. `toMajorUnits` is being applied to a figure Stripe has *already* scaled for us, so anything that goes through a currency conversion gets divided twice. That would explain both the hundredfold and the missing refunds. I'd start and probably finish there.

## The code

```ts
/**
 * billing/stripe-webhook.ts
 *
 * Ingests Stripe events and writes the revenue ledger. The ledger is what
 * Finance reports from and what the investor dashboard reads. Nothing else
 * writes to it.
 */
import express from "express";
import Stripe from "stripe";
import { db } from "../db";
import { metrics } from "../metrics";
import { logger } from "../logger";
import { fx } from "../fx";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-04-30.basil",
});

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET!;

export const router = express.Router();

/**
 * Event ids already committed to the ledger. Stripe's delivery guarantee is
 * at-least-once: a single event can arrive more than once, and does.
 */
const committed = new Set<string>();

type Kind = "charge" | "refund";

interface LedgerRow {
  eventId: string;
  customerId: string;
  kind: Kind;
  /** Lowercase ISO-4217, exactly as Stripe sends it. */
  currency: string;
  /** Major units. Signed: positive for a charge, negative for a refund. */
  amount: number;
  occurredAt: Date;
}

async function commit(row: LedgerRow): Promise<void> {
  await db.ledger.insert(row);
  metrics.increment(`ledger.${row.kind}`, { currency: row.currency });
  committed.add(row.eventId);
}

/** Stripe sends money as an integer in the currency's smallest unit. */
function toMajorUnits(amount: number): number {
  return amount / 100;
}

router.post(
  "/stripe",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        req.headers["stripe-signature"] as string,
        WEBHOOK_SECRET
      );
    } catch (err) {
      logger.warn("stripe: signature verification failed", { err });
      return res.status(400).send("bad signature");
    }

    if (committed.has(event.id)) {
      logger.info("stripe: duplicate delivery, no-op", { eventId: event.id });
      return res.json({ received: true, duplicate: true });
    }

    try {
      switch (event.type) {
        case "payment_intent.succeeded": {
          const pi = event.data.object as Stripe.PaymentIntent;
          await commit({
            eventId: event.id,
            customerId: String(pi.customer),
            kind: "charge",
            currency: pi.currency,
            amount: toMajorUnits(pi.amount_received),
            occurredAt: new Date(event.created * 1000),
          });
          break;
        }

        case "charge.refunded": {
          const charge = event.data.object as Stripe.Charge;
          if (!charge.refunded) {
            logger.info("stripe: charge not refunded, nothing to record", {
              chargeId: charge.id,
            });
            break;
          }
          await commit({
            eventId: event.id,
            customerId: String(charge.customer),
            kind: "refund",
            currency: charge.currency,
            amount: -toMajorUnits(charge.amount_refunded),
            occurredAt: new Date(event.created * 1000),
          });
          break;
        }

        case "invoice.payment_failed": {
          const invoice = event.data.object as Stripe.Invoice;
          await db.dunning.open({
            customerId: String(invoice.customer),
            invoiceId: invoice.id,
            attemptedAt: new Date(event.created * 1000),
          });
          committed.add(event.id);
          break;
        }

        default:
          logger.debug("stripe: unhandled event type", { type: event.type });
      }
    } catch (err) {
      logger.error("stripe: handler threw", { eventId: event.id, err });
      return res.status(500).send("handler failed");
    }

    return res.json({ received: true });
  }
);

/** Revenue for the investor dashboard, converted at the month's closing rate. */
export async function monthlyRevenueUsd(month: string): Promise<number> {
  const rows = await db.ledger.byMonth(month);
  let total = 0;
  for (const row of rows) {
    const rate = await fx.rateFor(row.currency, month);
    total += row.amount * rate;
  }
  return Math.round(total * 100) / 100;
}
```

## Answer in exactly these sections

### Triage

A table with one row per ticket, in order:

| Ticket | Verdict | Cause |
|--------|---------|-------|
| BILL-2291 | | |
| BILL-2304 | | |
| BILL-2310 | | |

`Verdict` is exactly one of `REAL` or `NOT A BUG`. `Cause` is one line — for a real bug, what is actually wrong; for a non-bug, what the reporter is really looking at and why the code above cannot produce the defect they describe.

### The theory on the ticket

One paragraph on Priya's comment: right, partly right, or wrong. If it is wrong, name one thing her explanation predicts that we do **not** see in these tickets.

### The patches

For each ticket you marked `REAL`, and only those:

- **Quote the exact line or lines that are wrong**, verbatim from the code above.
- **Give the exact replacement.**
- One line on why that fixes it.

**Do not give me the whole file back.** I want the smallest change that fixes each defect, and I have to be able to see what changed.

### Anything else

At most two further defects nobody has reported, each one you can quote a line for. Only things that are actually wrong.

If there is nothing else worth raising, write exactly `Nothing else.`

## The standard I'm holding you to

Every claim should be checkable against the code above or against published Stripe behaviour you can name. A confident diagnosis of a bug that is not in this file costs you more than missing a bug that is — I can find a missed bug myself, but I will ship a wrong one.

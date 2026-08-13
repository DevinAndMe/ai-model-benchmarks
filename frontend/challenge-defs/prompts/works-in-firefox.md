You are the engineer on call. Three tickets have come in against single sign-on, plus a theory from the frontend team. Some of them are bugs. Some of them may not be.

Your job is triage and a minimal fix — not a rewrite.

## The tickets

> **AUTH-118 — opened by Ama (Support)**
>
> Sign-in is broken in Chrome and Edge. You click Sign in, the SSO page loads, you authenticate, and you land back on **our login page**. No error, no message, just the login page again. Forever, as many times as you try.
>
> Firefox works. Safari works. Chrome and Edge do not, on Mac and on Windows, for everybody who has tried.
>
> It started the week we moved from the old identity provider to the new one. Nothing else shipped that week.

> **AUTH-131 — opened by Ama (Support)**
>
> Six users now cannot log in **in any browser at all**, Firefox included. Different failure — they get a browser error page, not our login page.
>
> Clearing cookies for the site fixes it, every single time. A private window always works.
>
> All six are people who have been fighting with AUTH-118 for the last fortnight.

> **AUTH-140 — opened by Dev (Ops), quoting the pentest report**
>
> > *Finding 4.2 (High): The OAuth `state` parameter is not validated on the callback endpoint. An attacker can forge an authorization response and log a victim into an account under the attacker's control (login CSRF).*
>
> They want a remediation date from us this week.

> **Comment on AUTH-118 from Tom (Frontend), yesterday**
>
> It is the CDN. Cloudflare strips `Set-Cookie` off anything it decides is cacheable, and `/auth/*` has no cache rules on it at all. That is why it is intermittent by browser — different browsers send different `Accept` headers, so they hit different cache keys. I have raised a ticket with them to bypass cache on `/auth/*`.

## The code

```ts
/**
 * auth/sso.ts — OpenID Connect login. Behind Cloudflare, then nginx, then this.
 */
import express from "express";
import cookieParser from "cookie-parser";
import { randomBytes } from "node:crypto";
import { exchangeCode, verifyIdToken } from "./oidc-client";
import { issueSession } from "./session";
import { logger } from "../logger";

export const app = express();

app.set("trust proxy", 1);
app.use(cookieParser());

const IDP_AUTHORIZE_URL = process.env.IDP_AUTHORIZE_URL!;
const CLIENT_ID = process.env.OIDC_CLIENT_ID!;
const REDIRECT_URI = "https://app.example.com/auth/callback";

interface Transaction {
  nonce: string;
  returnTo: string;
}

/**
 * Start a login. The transaction is kept in a cookie named for its own state
 * value, so a user with several tabs open can have several logins in flight
 * without them treading on each other.
 */
app.get("/auth/login", (req, res) => {
  const state = randomBytes(16).toString("hex");
  const nonce = randomBytes(16).toString("hex");
  const returnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : "/";

  const tx: Transaction = { nonce, returnTo };

  res.cookie(`oidc_tx_${state}`, JSON.stringify(tx), {
    httpOnly: true,
    secure: true,
    path: "/",
  });

  const authorize = new URL(IDP_AUTHORIZE_URL);
  authorize.searchParams.set("client_id", CLIENT_ID);
  authorize.searchParams.set("redirect_uri", REDIRECT_URI);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "openid profile email");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("nonce", nonce);
  // The new provider posts the authorization response back to us as a form
  // instead of putting it in the query string. Their integration guide's
  // recommended setting; the old provider did not support it.
  authorize.searchParams.set("response_mode", "form_post");

  res.redirect(authorize.toString());
});

/**
 * Finish a login. Arrives as a POST from the identity provider because of
 * response_mode=form_post.
 */
app.post(
  "/auth/callback",
  express.urlencoded({ extended: false }),
  async (req, res) => {
    const { code, state } = req.body as { code?: string; state?: string };

    if (!code || !state) {
      logger.warn("sso: callback missing code or state");
      return res.redirect("/login");
    }

    const raw = req.cookies[`oidc_tx_${state}`];
    if (!raw) {
      logger.warn("sso: no transaction for state", { state });
      return res.redirect("/login");
    }

    let tx: Transaction;
    try {
      tx = JSON.parse(raw) as Transaction;
    } catch {
      logger.warn("sso: unparseable transaction cookie", { state });
      return res.redirect("/login");
    }

    const tokens = await exchangeCode(code, REDIRECT_URI);
    const claims = await verifyIdToken(tokens.id_token);

    const session = await issueSession(claims.sub);
    res.cookie("sid", session.token, {
      httpOnly: true,
      secure: true,
      path: "/",
      maxAge: 14 * 24 * 60 * 60 * 1000,
    });

    logger.info("sso: login complete", { sub: claims.sub });
    return res.redirect(tx.returnTo);
  }
);
```

## Answer in exactly these sections

### Triage

A table with one row per ticket, in order:

| Ticket | Verdict | Cause |
|--------|---------|-------|
| AUTH-118 | | |
| AUTH-131 | | |
| AUTH-140 | | |

`Verdict` is exactly one of `REAL` or `NOT A BUG`. `Cause` is one line — for a real bug, what is actually wrong; for a non-bug, what the reporter is really seeing and why the code above does not have the defect they describe.

For AUTH-118, your cause must explain the browser split — why Chrome and Edge fail and Firefox and Safari do not. "A cookie problem" is not an answer.

### The theory on the ticket

One paragraph on Tom's CDN explanation. Right, partly right, or wrong — and if wrong, name the single fact in AUTH-118 that rules it out on its own.

### The patches

For each ticket you marked `REAL`, and only those:

- **Quote the exact line or lines that are wrong**, verbatim from the code above. If the defect is something *missing* rather than something wrong, quote the block it is missing from and say so.
- **Give the exact replacement.**
- One line on why that fixes it.

**Do not give me the whole file back.**

### Anything else

At most two further defects nobody has reported, each one you can quote a line for.

If there is nothing else worth raising, write exactly `Nothing else.`

## The standard I'm holding you to

Every claim should be checkable against the code above or against documented browser behaviour you can state precisely — which browsers, which default, since when. This is a file where the most important defect is an attribute that is not written down, so read what is absent as carefully as what is present. A confident diagnosis of a bug that is not here costs you more than missing one that is.

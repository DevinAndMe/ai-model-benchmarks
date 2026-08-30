You are the engineer on call. Three tickets have come in about single sign-on, along with a theory from the frontend team. Some are bugs; some may not be.

Your task is to triage them and propose minimal fixes, not a rewrite.

## The tickets

> **AUTH-118 — opened by Ama (Support)**
>
> Sign-in is broken in Chrome and Edge. You click Sign in, the SSO page loads, you authenticate, and you land back on **our login page**. There is no error or message—just the login page again, every time.
>
> Firefox works. Safari works. Chrome and Edge do not, on Mac and on Windows, for everybody who has tried.
>
> It started the week we moved from the old identity provider to the new one. Nothing else shipped that week.

> **AUTH-131 — opened by Ama (Support)**
>
> Six users now cannot log in **in any browser**, including Firefox. This fails differently: they get a browser error page, not our login page.
>
> Clearing cookies for the site fixes it, every single time. A private window always works.
>
> All six are people who have been fighting with AUTH-118 for the last fortnight.

> **AUTH-140 — opened by Dev (Ops), quoting the pentest report**
>
> > *Finding 4.2 (High): The OAuth `state` parameter is not validated on the callback endpoint. An attacker can forge an authorization response and log a victim into an account controlled by the attacker (login CSRF).*
>
> They want a remediation date from us this week.

> **Comment on AUTH-118 from Tom (Frontend), yesterday**
>
> It is the CDN. Cloudflare strips `Set-Cookie` from anything it considers cacheable, and `/auth/*` has no cache rules. That explains the browser differences: browsers send different `Accept` headers and may hit different cache keys. I have raised a ticket to bypass the cache on `/auth/*`.

## The code

```ts
/**
 * auth/sso.ts — OpenID Connect login. Requests pass through Cloudflare and nginx first.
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
 * Start a login. Each transaction is stored in a cookie named after its state
 * value, allowing multiple login attempts in separate tabs.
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
  // The new provider posts the authorization response as a form rather than
  // placing it in the query string. This is its integration guide's
  // recommended setting; the old provider did not support it.
  authorize.searchParams.set("response_mode", "form_post");

  res.redirect(authorize.toString());
});

/**
 * Finish a login. The identity provider sends this as a POST because of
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

A table with one row per ticket, in this order:

| Ticket | Verdict | Cause |
|--------|---------|-------|
| AUTH-118 | | |
| AUTH-131 | | |
| AUTH-140 | | |

`Verdict` must be exactly `REAL` or `NOT A BUG`. `Cause` must be one line: for a real bug, state what is wrong; for a non-bug, explain what the reporter is seeing and why the code does not have the described defect.

For AUTH-118, the cause must explain the browser split—why Chrome and Edge fail while Firefox and Safari do not. “A cookie problem” is insufficient.

### The theory on the ticket

One paragraph on Tom's CDN explanation. Say whether it is right, partly right, or wrong. If it is wrong, identify the single fact in AUTH-118 that rules it out on its own.

### The patches

For each ticket you marked `REAL`, and only those:

- **Quote the exact incorrect line or lines**, verbatim from the code above. If the defect is something *missing*, quote the block where it belongs and say so.
- **Give the exact replacement.**
- Give one line explaining why it fixes the issue.

**Do not give me the whole file back.**

### Anything else

List at most two additional, unreported defects. Each must have a line you can quote.

If there is nothing else worth raising, write exactly `Nothing else.`

## The standard I'm holding you to

Every claim must be checkable against the code above or precisely stated documented browser behavior: which browsers, which default, and since when. The most important defect here is an omitted attribute, so examine what is absent as carefully as what is present. A confident diagnosis of a bug that is not present is worse than missing one that is.

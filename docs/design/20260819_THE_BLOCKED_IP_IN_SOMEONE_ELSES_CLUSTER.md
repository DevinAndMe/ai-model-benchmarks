# The blocked IP in someone else's cluster

A `:free` Nemotron model refuses to read clips out of my S3 bucket. The error
names an IP address that doesn't exist anywhere in my infrastructure.

---

## The diagnosis

Short answer: it's not a policy block, and it's not about AWS or the free tier.
It's a bug in NVIDIA's own infrastructure.

The tell is the exact wording:

```
Host 'johanna-benchmarks-assets.s3.amazonaws.com' resolves to blocked IP '10.96.5.99'
```

`10.96.0.0/12` is the default **Kubernetes service CIDR** — a ClusterIP inside
NVIDIA's own cluster. So inside their inference pod, DNS for your bucket is
coming back as an in-cluster address (egress proxy, DNS rewrite, or a
search-domain/wildcard artifact), and then their SSRF guard — which correctly
refuses to fetch from private IPs — rejects the result of their own rewrite. The
check runs *after* the interception, which is what makes it self-inflicted.

Your bucket isn't involved. Public DNS resolves that host normally:

```
johanna-benchmarks-assets.s3.amazonaws.com → s3-w.us-east-1.amazonaws.com
  52.216.52.81, 16.15.191.225, 54.231.228.9, …
```

All public S3 IPs. Nothing resolves to 10.x anywhere outside their cluster.

Three more things that argue against the "free models can't use AWS" theory:

- The failure happens at **name resolution**, before any fetch, before any auth
  or bucket-policy evaluation. A tier restriction would reject the request, not
  the DNS answer.
- It surfaces as a **502 "usually transient"** — an unhandled exception in the
  media loader, not a deliberate refusal. A policy block is a 4xx with a reason.
- `:free` Nemotron routes to NVIDIA's own NIM endpoints rather than a
  third-party host, so you're seeing their cluster's egress path specifically.
  Other models on the same clip URLs work, which is the same conclusion from the
  other direction.

If you ever want to confirm it in one shot: hand the same model a video URL on a
completely unrelated host. My expectation is it fails identically with some
other 10.x address, which would prove it's their egress path and has nothing to
do with S3.

Fine to just leave these models unable to see clips. For the record, should it
ever become worth revisiting: `assetsBaseUrl()` at `frontend/src/lib/s3.ts:20`
already honors `NEXT_PUBLIC_ASSETS_BASE_URL`, so putting CloudFront in front
would be an env-var change rather than a code change — though if their cluster
rewrites all external egress, a different hostname won't help either. The route
that would actually dodge it is inlining video as base64 the way
`resolveInputMedia` already does for audio (`runExecution.ts:114`), and screen
recordings are too large for that to be appealing.

---

## Beyond that

Six things I didn't say the first time, roughly in descending order of how much
a technical audience will enjoy them.

### 1. The bug *is* the security control working

This is the good part. The SSRF guard is not a mistake — it's mandatory. A
multi-tenant inference provider that accepts a user-supplied `video_url` has
built, without meaning to, a general-purpose SSRF endpoint. I hand you a URL,
you fetch it from inside your network, and the model reads the response back to
me in plain English. The LLM is the exfiltration oracle.

Point it at `http://169.254.169.254/latest/meta-data/iam/security-credentials/`
and a cloud provider hands over instance credentials. Point it at the Kubernetes
API server and ask the model to "transcribe the video" — worst case it describes
what it sees, which is a JSON blob of your cluster state.

So the blocklist has to exist. It fired correctly. It rejected a private IP,
which is exactly its job. The failure is that the thing it was protecting
against was produced by their own DNS layer, one hop earlier, from a request
that was aimed at a public bucket the whole time.

**The frame:** two individually correct systems, composed wrong. The security
control assumes DNS tells the truth. In a service mesh, DNS is a lie by design.
Nobody wrote a bug — the bug is in the seam.

### 2. The number is even funnier than it looks

`10.96.0.1` is, by strong convention, the Kubernetes API server's ClusterIP in
that CIDR. It's the first address handed out of the service range on a default
`kubeadm` install.

The blocked address was `10.96.5.99`. A neighbor. Same street.

So their SSRF guard stopped a request three doors down from their own control
plane — a request that was only pointed at that neighborhood because their own
resolver put it there. If the guard *hadn't* fired, the interesting question
isn't whether my video would have loaded. It's what that ClusterIP actually
serves.

### 3. The error message is a free architecture diagram

Read what leaked, in one sentence of exception text:

- They run **Kubernetes** (service CIDR, ClusterIP).
- Their service CIDR is **10.96.0.0/12** — the `kubeadm` default, so likely not
  a heavily customized network.
- The media loader is **Python** (`Exception:` prefix, bare re-raise).
- The message is **doubled** — `Failed to load video from <url>: Failed to load
  video from <url>: <real reason>`. Two layers of code both caught the same
  exception and re-raised it with an identical prefix. That's a wrapper around a
  wrapper, and nobody unwrapped.
- The whole thing came back as a **502**, meaning the outermost layer never
  classified it at all.

None of that is secret, and none of it is exploitable on its own. It's just a
reminder that verbose exceptions cross trust boundaries, and that your stack
traces are someone else's recon.

### 4. "Usually transient. Try again." is wrong, and that's a UX bug worth naming

This failure is 100% deterministic. Same URL, same model, same result, forever.
But it arrives as a 502, and every retry heuristic in the industry treats 5xx as
"the server had a bad moment, back off and try again."

So the system confidently advises you to do the one thing guaranteed not to
work. Retry policies keyed on status code rather than on cause will always have
this failure mode: a permanent error wearing a transient error's uniform.

### 5. I could only see this because of a commit from two days ago

This is my favorite part and it's the most honest thing in the doc.

The two commits right before this:

```
a564367  Arena: a 200 carrying an error is a failure, and any column can be re-run
5800698  Arena: show the provider's actual error, not "400 Provider returned error"
```

Before that change, this exact failure rendered as **"Provider returned error."**
That's it. That's the whole message. No host, no IP, no mechanism — a dead end
that would have sent me straight to the AWS console to audit bucket policies I
never needed to touch.

The entire diagnosis above exists because I stopped swallowing the provider's
error text 48 hours earlier. Observability work doesn't feel like progress when
you do it. It cashes out later, at a random moment, on a bug you couldn't have
predicted.

### 6. The cheap experiment that would settle it live

Two tests, in order, and they distinguish between the two competing hypotheses:

1. **Same model, video URL on a completely unrelated host.** If it also fails
   with some 10.x address → their egress path rewrites *everything*, and S3 was
   never special. If only S3 fails → there's a host-specific rewrite, maybe an
   in-cluster S3 mirror or a MinIO gateway sitting on that name.
2. **Same model, a URL whose host is already a public IP literal.** If that
   works, the interception is happening purely at the DNS layer, not in a
   transparent egress proxy. That pins the mechanism precisely.

Test 1 is the one worth doing on camera — one paste, one run, hypothesis
confirmed or destroyed in front of everybody. My money is on the first branch,
but I'd rather be wrong live than right in private.

---

## How to frame it on stream

### Cold open

Put the raw error on screen. Say nothing except: *"Something in this message is
not mine. First person to spot it wins."*

Then wait. The whole segment lives or dies on the pause. The audience that knows
Kubernetes will hit `10.96` within seconds and feel brilliant; everyone else
gets the reveal. Both experiences are good, which is rare.

### The shape

It's a whodunit, and it should be paced like one:

| Beat | Content |
|---|---|
| The accusation | "My bucket is misconfigured." Obvious, wrong, and what everyone assumes. |
| The alibi | One `nslookup`. Public IPs. The bucket is clean. Thirty seconds of work. |
| The clue | `10.96.5.99` — an address that cannot exist in this story. |
| The reveal | It's not my network. It's theirs. Their resolver, their blocklist, their loop. |
| The twist | Their security control did its job perfectly. That's *why* it broke. |
| The moral | I could only read the clue because I'd fixed the error display two days ago. |

### Title options

- **"The IP address that wasn't mine"**
- **"NVIDIA's SSRF guard blocked NVIDIA"**
- **"Read the error message. No, actually read it."**
- **"10.96.5.99"** — bare number as a title, no context, pure curiosity bait.
- **"The bug was the security working"**

### The line to land

> I spent thirty seconds on DNS instead of an hour in the AWS console, and the
> only reason I knew to do that is that the error message was allowed to finish
> its sentence.

### Tone note

Don't dunk on NVIDIA. It undersells the story and it ages badly. The interesting
version isn't "big company ships bug" — it's "two correct systems, composed,
produce an incorrect one, and the failure surfaces four layers away from the
seam as a misleading 502." That's a bug class every single person watching has
shipped. Nobody learns anything from a dunk, and everybody learns something from
the seam.

The best moment available to you is the reversal in section 5: the segment looks
like it's about someone else's infrastructure, and it turns out to be about your
own logging discipline. Land the diagnosis, let the audience enjoy being right
about Kubernetes, then pivot: *"and I want to show you why I could even see
this."* Close on the commit log.

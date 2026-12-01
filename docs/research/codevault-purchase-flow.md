# Codevault Purchase Flow — Design Exploration

Source: live www.codevault.com, inspected 2026-12-01 (server-rendered HTML, site CSS, client JS bundles, "How to buy" help article). Cart/checkout screens are client-rendered, so items marked *(inferred)* come from route tables and i18n strings in the JS, not a rendered screen.

## Flow (UML activity diagram)

```mermaid
flowchart TD
    start((●)) --> home[Homepage /]
    home -->|search bar / category nav| search[Search results<br>/store/all?text=… or /store/games]
    home -->|carousel / deal card| pdp
    search -->|product card| pdp[Product page<br>/&lt;platform&gt;-&lt;title&gt;-&lt;key&gt;-&lt;region&gt;]

    pdp --> pickOffer{Pick offer<br>Recommended vs Other offers}
    pickOffer --> choice{Action?}
    choice -->|Add to cart| added[Modal: 'Added to cart'<br>You have N items in your cart<br>Continue shopping · View cart]
    choice -->|Buy now| add[/checkout/add<br>adds item, redirects/]
    choice -->|Wishlist ♥| wish[Wishlist] --> pdp

    added -->|Continue shopping| search
    added -->|View cart| cart
    add --> cart
    header[Header cart icon<br>'My shopping cart'] --> cart

    cart[Cart = /checkout<br>'Your cart': items, coupon,<br>Summary, Total, email] -->|Proceed to checkout| pay[/checkout/payment<br>payment method, service fee,<br>Codevault Wallet/]
    cart -->|empty| empty['Your cart is empty'<br>Back to Homepage] --> home
    pay --> result{Payment result}
    result -->|accept| ok[/payment/accept/:order<br>'Get your product'/]
    ok --> ts{Cloudflare Turnstile<br>'are you a real human being?'}
    ts -->|pass| load[Loading…] --> keys[Key revealed + email]
    ts -->|issues| ticket[Create ticket]
    result -->|decline| fail[/payment/decline/:order] --> pay
    result -->|KYC needed| kyc[/payment/kyc-success/:order/] --> ok
    keys --> stop((◉))
```

## Sequence (who talks to whom)

```mermaid
sequenceDiagram
    actor U as Shopper
    participant S as SPA (React)
    participant API as Codevault API
    participant P as Payment provider
    U->>S: search "elden ring"
    S->>API: search query
    API-->>S: product cards
    U->>S: open product, pick offer
    alt Add to cart
        U->>S: Add to cart
        S->>API: add offer to cart
        S-->>U: modal "Added to cart" (Continue shopping / View cart)
    else Buy now
        U->>S: Buy now
        S->>S: route /checkout/add → /checkout
    end
    U->>S: Proceed to checkout (email, coupon)
    S->>API: create order
    U->>S: choose payment method
    S->>API: recalc service fee
    S->>P: pay
    P-->>S: accept / decline
    S-->>U: /payment/accept → key + email
```

## Design choices observed

**Flow / UX**
- **Guest checkout.** Registration optional; only email required ("Where to deliver the order?"). "Remember me" stores details on device.
- **Cart *is* checkout step 1.** No `/cart` route (404); cart lives at `/checkout` titled "Your cart". Two-step funnel: `/checkout` → `/checkout/payment`.
- **Buy now = shortcut, not separate flow.** Hits `/checkout/add`, drops the item into the same cart, lands in checkout. One pipeline for both CTAs.
- **Add to cart doesn't navigate.** Centered modal (confirmed via screenshot) over dimmed PDP: custom cart icon with green check `#23c299`, "Added to cart", running count "You have **3 items** in your cart". Two equal-width buttons: **Continue shopping** = filled yellow (primary), **View cart** = white-outline (secondary). Primary action keeps user shopping, not checking out: optimizes basket size over speed. Quick-funnel path is Buy now instead.
- **Distraction-free checkout.** Checkout shell is ~14 KB vs ~170 KB storefront; main nav/mega-menu dropped.
- **Marketplace model surfaced on PDP.** "Recommended offers" vs "Other offers" from different vendors; price button reads "Add to cart - {price}".
- **Price transparency, partial.** "Price is not final. Service fee applies at checkout." Fee computed after payment-method selection (common friction point).
- **Trust signals dense on PDP.** Region lock ("Can be activated in Lithuania"), platform + activation guide link, "Digital key", "Instant delivery", "Instant refunds", "4 people watching this product" (urgency), reviews with category scores, Trustpilot.
- **Upsell / retention in cart.** "Inspired by your picks", cashback, Codevault Wallet, coupon ("Got discount code?"), charity donation, mystery gift.
- **SEO-heavy product slugs.** `/steam-elden-ring-pc-steam-key-europe`: platform-title-type-region; one page per region variant.

**Visual**
- **Font:** Metropolis (400/600/800) + custom *Metropolis Monospace* for numbers/prices. Self-hosted woff2, `font-display: swap`.
- **Palette (CSS frequency):** brand purple `#4618ac` / `#351183` / `#1f0a4d` (dark bg), accent yellow `#fad318` (primary CTA, most-used color), green `#23c299` (success/discount), pink `#e76a8c` / red `#d32252` (alerts), lavender `#b3aac9` / `#dcd8e6` (muted text).
- **Dark-purple theme, yellow CTAs** → high contrast for Buy/Add to cart.
- **Stack:** React SPA with SSR (React Router routes, react-intl strings, hashed CSS-module classnames like `QZYzul`), images via `imgproxy.codevault.games`.

## Icons — not Material Symbols

Checked: no Material Symbols/Icons font, no Google Fonts link, no icon font at all in CSS. Every icon is an **inline SVG** React component (`fill="currentColor"`, sized by inline style).

| Source | Evidence | Used for |
|---|---|---|
| **Custom in-house set** (majority) | odd viewBoxes 32×32, 33×32, 9×15, 14×14, 24×25; 2px stroke, round caps; component names `HeartIcon`, `CrossIcon` | category nav (Games, gift cards), chevrons, close, search, cart, wishlist |
| **Heroicons-style outline** | `viewBox="0 0 24 24" stroke-width="1.5"` — Heroicons v2 signature | a few UI glyphs (menu/settings-type) |
| **Font Awesome** | `viewBox="0 0 448 512"` — FA signature | Discord icon in footer |
| **Brand logos** (hand-made) | Steam, Amazon, Fortnite, X, Facebook, Reddit, Instagram, Trustpilot SVGs | category + social links |

Takeaway for our build: we're free to use Material Symbols (or Lucide) as our own choice — just not "copying" Codevault's set, since theirs is custom.

## Post-payment: "Get your product" (screenshot)

After a successful payment the user lands on a full-purple page titled **Get your product**, with the subtitle *"Safety first, are you a real human being?"* and a **Cloudflare Turnstile** widget ("Verifying…"). When the check passes, the page shows a loader, then the key.
- **Bot gate before the key is revealed.** This stops scripted scraping or resale of keys straight from the success page. Turnstile is usually invisible or one click, so most humans barely notice it.
- **Support beside the step most likely to fail:** a yellow "!" speech-bubble icon, "Having issues?", friendly copy and an outline **Create ticket** button.
- The key is still not on the page until the gate passes. This fits the claim model: the reveal happens on the server, after verification.

Implication for us: the reveal endpoint should verify a Turnstile token on the server before it sets `revealedAt` and returns the code. Apply this on both the post-payment page and the library's "View keys".

## Gaps (needs a real browser session)
- Payment step layout.
- Payment method list and fee amounts per method.
- Whether header cart opens a mini-cart drawer or goes straight to `/checkout`.

---

# Accounts: sign-up, login, account area

Source: screenshots of a real logged-in Codevault account (2026-12-01). Personal data is redacted and not recorded here.

## Our scope vs Codevault

| Area | Codevault | Us |
|---|---|---|
| Login | password (being removed), email magic link, OAuth | **Email magic link only** (no passwords) |
| OAuth | Google, Facebook, X, Twitch, Discord, Apple (+ Steam link for gifting) | **Not built.** Noted as a future option; the schema leaves room for it |
| Transactional email | own | **Resend** (magic link email, in scope) |
| Wallet / Enebium / cashback / tickets / MFA | yes | not now (documented only) |
| Orders + keys library + claimed state | yes | **yes** |

## Notable: "Password login is going away"

Codevault shows a modal (same purple card as "Added to cart", single yellow **Got it** button): *"From December 7, 2026, you won't be able to log in with a password. You'll log in with a link sent to your email, or with a social account."*
→ Codevault is moving to **passwordless**: email magic link + OAuth. Its "Change password" page will become legacy.
→ This matters for our "email only" decision. See the open question at the bottom.

## Auth flow (UML activity)

```mermaid
flowchart TD
    s((●)) --> entry{Entry point}
    entry -->|header Log in / Register| form[Enter email + Turnstile widget]
    entry -->|guest checkout done| claim[Offer: create account with order email]
    form --> ts{Server verifies<br>Turnstile token}
    ts -->|fail| form
    ts -->|pass| known{Account exists?}
    known -->|no| create[Create user<br>status=unverified] --> send
    known -->|yes| send[Send magic link<br>via Resend]
    send --> click[User opens link]
    click --> valid{Token valid,<br>unused, not expired?}
    valid -->|no| form
    valid -->|yes| verify[Mark email verified] --> sess[Create session cookie]
    claim --> ts
    sess --> back[Return to previous page / checkout]
    back --> e((◉))
    oauth[Future: OAuth Google/Facebook…<br>link by verified email]:::future -.-> sess
    classDef future stroke-dasharray: 5 5
```

Auth rules:
- **Turnstile on every "send link" request**, including login, register and the post-guest-checkout claim. The server checks the token with Cloudflare `siteverify` *before* it looks up the account or calls Resend. Without this, bots could spam Resend (cost, sender reputation) and probe which emails have accounts.
- Same response whether the email exists or not ("Check your inbox"). This blocks account enumeration.
- Each Turnstile token is single-use and short-lived; verify it once, server-side only.
- Opening the magic link needs no second Turnstile check: the single-use token is the proof.

## Account area (observed IA)

The header avatar opens a dropdown with **Favorites · My account · Balance (€0.00, green) · Enebium · Cashback · Orders · Keys library · Logout**. Every item has an outline icon in the same custom style.

The left sidebar uses the dark-purple brand color, with collapsible groups:

- **My account**
  - **Overview:** Profile card (generated username `enebian_<hex>`, email, robot avatar, edit pencil). Balance card (Total, gift card balance with a "+" button, bonus with a transfer button). "Latest purchases" cover grid with a "View keys library" button.
  - **Login history.**
- **Balance** → Wallet overview. Total in big green monospace `#23c299` with a note: "estimated based on the most recent conversion rate".
- **Orders:** table with Date, Status, Order title, Order ID, Payment method, Total, Details. Status is text-only and colour-coded: `ORDER FULFILLED` green, `PAYMENT INCOMPLETE` red. Search by order ID plus "Reset filters". Abandoned and failed payments stay visible as orders.
- **Keys library ("My Library"):** table with cover thumbnail, Date, Order ID, Product name, Seller, Price, and a **View keys** link. Keys are hidden behind that click, which is the "claimed / opened" trigger.
- **Tickets:** "Sort by" dropdown. The empty state is a smiley icon, uppercase "NO OPEN TICKETS" and friendly copy.
- **Settings**
  - **My personal info:** cards for Username (+ "My store", the seller side), Personal details (name, phone), Invoice details (VAT ID, Company ID) and Account verification (KYC, green "Active" banner).
  - **Change password:** old, new, repeat, yellow Save.
  - **Connected apps:** one row per provider. "Connect" is a purple filled button. Connected rows show a green check, "Connected" and a "Remove" link. Steam is different: "Add Steam account" with multiple accounts allowed.
  - **Multi factor authentication:** TOTP app, "Active since" timestamp, red outline **Turn off** button with a power icon, "Remove app".

Visual patterns: page titles in uppercase small caps (`OVERVIEW`, `ORDERS`), white cards on a light lavender canvas, breadcrumbs (`Settings • Connected apps`), thin 1px purple outline secondary buttons, yellow reserved for primary save/confirm. Icons are the same custom outline set as the storefront (wallet, cart, gamepad, headset, gear, power, smiley).

## Data model (UML class diagram, our scope)

```mermaid
classDiagram
    class User {
      uuid id
      string email  «unique, lowercased»
      timestamp emailVerifiedAt
      string displayName
      timestamp createdAt
    }
    class LoginToken {
      uuid id
      bytes tokenHash  «store hash, never raw»
      timestamp expiresAt
      timestamp usedAt
    }
    class Session {
      uuid id
      bytes tokenHash
      timestamp expiresAt
      string userAgent
      string ip
    }
    class OAuthIdentity {
      «future»
      string provider
      string providerUserId
    }
    class Order {
      uuid id
      string publicId  «o-xxxx»
      OrderStatus status
      int totalCents
      string currency
      string paymentMethod
      timestamp createdAt
    }
    class OrderItem {
      uuid id
      uuid productId
      uuid offerId
      int unitPriceCents
    }
    class Key {
      uuid id
      bytes codeEncrypted  «encrypted at rest»
      KeyState state
      timestamp revealedAt  «claimed = first reveal»
      timestamp refundedAt
    }
    class OrderStatus {
      «enum»
      PAYMENT_INCOMPLETE
      PAID
      FULFILLED
      REFUNDED
    }
    class KeyState {
      «enum»
      UNREVEALED  «refundable»
      REVEALED    «claimed, not refundable»
      REFUNDED
    }
    User "1" --> "*" Session
    User "1" --> "*" LoginToken
    User "1" --> "*" OAuthIdentity
    User "1" --> "*" Order
    Order "1" --> "1..*" OrderItem
    OrderItem "1" --> "1" Key
```

## Key claim / refund rule (UML state)

```mermaid
stateDiagram-v2
    [*] --> UNREVEALED: order fulfilled
    UNREVEALED --> REVEALED: user clicks "View keys"<br>(set revealedAt, irreversible)
    UNREVEALED --> REFUNDED: refund request<br>(vendor refund terms)
    REVEALED --> [*]: refund only via support ticket
    REFUNDED --> [*]
```

Rules this implies:
- The reveal happens **server-side, inside a transaction**: write `revealedAt` before returning the code. Never send codes to the client before the reveal.
- A refund is allowed only while `state = UNREVEALED`. Check it and change state atomically, so a reveal and a refund can't race.
- The library list shows product, seller and price **without** the code, as Codevault does.
- Guest orders attach to the account later through the order email.

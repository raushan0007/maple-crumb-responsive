# Maple & Crumb: one bakery site that works on every screen

A laptop-only bakery website (from the Handshake AI Skills Studio mission *Responsive Design: Make a Client's Website Work on Every Screen*) rebuilt mobile-first so it works on a phone, a tablet and a laptop.

- **Screen Console (read-only, checks run live in your browser):** `console/`
- **The finished site:** `site/index.html`
- **Before:** `original/` (unchanged starter, for comparison)

## Design decisions (`design.json`)

| Decision | Choice | Why |
|---|---|---|
| Always-visible links on phones | Our Menu, Visit Us, Order Online, Gift Cards, in a bottom bar | Rosa's numbers: Our Menu 38%, Visit Us 27%, Order Online 21% of phone visits; most gift cards are bought on phones |
| In the ☰ menu | Home, Our Story | 5% and 9% of phone visits |
| Breakpoint | 1024px | The full row (logo + 6 links) fits comfortably from here; tablets get the phone navigation |
| Menu card on phones | Item, Allergens, Price on the card; Description, Size, Baked on behind **Details** | Phone visitors mostly check prices and allergens and rarely read descriptions; nothing is removed |

## What changed

- Viewport tag on every page
- Fluid layout: fixed pixel widths (`.wrap`, `.hero img { width: 560px }`, table, form, map…) replaced with `max-width` and flexible boxes
- 44×44px+ tap targets (☰ button, bottom bar, footer links, Details buttons, form fields)
- 16px form text so iPhones don't zoom in
- The Our Menu dropdown opens on tap/click (▾ button) and keyboard focus, not only hover
- Rosa's change request: a new Gift Cards page ($25 / $50 / $100 + Buy → Order Online), linked in the nav and the bottom bar

Built with help from Claude.

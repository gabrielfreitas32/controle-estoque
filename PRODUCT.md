# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two people who own and run a small Brazilian e-commerce together (the owner and his fiancée, business partners). They pack and ship marketplace orders (Shopee, Mercado Livre, TikTok Shop) themselves. One of them prefers the dark theme and the other prefers the light theme, so both themes must be equally good. Each person has their own login (admin); operator logins exist for future helpers.

## Product Purpose
An internal stock-control tool: every unit that enters or leaves is scanned by EAN barcode, so the stock count is always right without manual inventory spreadsheets. Success means scanning stays instant and error-proof, the balance after each scan is readable at a glance, and the owners can see what the stock is worth at cost price.

## Positioning
Built around the scan itself: one barcode read = one recorded movement, with the order reference attached, kits that expand into their components at shipping time, an undo window, and an offline queue so scanning never stops when the internet drops.

## Operating Context
- USB barcode scanner on a desktop computer (types the EAN and Enter), and the iPhone camera as a second scanner.
- Used at the packing table during order dispatch, in bursts, often many scans per minute; the screen is read from arm's length.
- Runs in the cloud (Cloudflare Workers + D1) and is installed on the iPhone home screen as a web app (PWA) that works offline for scanning.
- Screens: Bipar (entrada/saída), Estoque (balance, cost value, alerts, possible kits), Histórico (with estorno), Ranking (best sellers), Cadastro (products and kits), Inventário (counting), Usuários.

## Capabilities and Constraints
- Scan feedback must be fast: no animation may delay the next scan; sound beep plus visual feedback on every scan.
- Logic, API and data must stay as they are when the look changes.
- Vanilla HTML/CSS/JS, no build step; fonts are self-hosted (the app must work offline). The bundled face is Geist (variable, self-hosted subset in frontend/css/fonte.css).
- Portuguese (Brazil) interface.

## Brand Commitments
- The store has its own brand, but the owners do not want it in this tool: the system has its own neutral identity ("Controle de Estoque").
- Nothing in the current look is sacred: colors, fonts and structure may all change; only function stays.

## Evidence on Hand
Real product data lives in the cloud database (hair-care products such as shampoo, conditioner and masks, kits, marketplace order references). Screenshots use sample data with the same shape. No testimonials or metrics exist and none should be invented.

## Product Principles
- The scan comes first: nothing on screen competes with the scan field and its result.
- Readable from arm's length: the product name and the balance are the biggest things after a scan.
- Errors are impossible to miss; success is calm.
- Both themes are first-class, not one theme plus an afterthought.
- Never lose a scan: offline, undo and estorno are part of the design, not edge cases.

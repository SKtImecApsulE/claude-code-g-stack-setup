# Dalal Terminal

A dense, keyboard-driven trading terminal for your own Zerodha Kite and Groww accounts. It runs only on your computer.
The look and command style follow professional trading terminals; it is not connected to or endorsed by Bloomberg, Zerodha, Groww or NSE.

## Try it without an account

```bash
npm run demo
```

Opens at http://127.0.0.1:4874 with invented companies and accounts (passphrase `demo-passphrase`). Nothing reaches a broker.

## Use it with your accounts

Needs [Node.js](https://nodejs.org) 20 or newer. There is nothing to install.

```bash
npm start
```

Open http://127.0.0.1:4873 and choose a passphrase. Then type `BRK`:

| | Zerodha | Groww |
|---|---|---|
| Cost | Personal plan, free | Listed at ₹499 a month plus tax |
| Get keys | developers.kite.trade, new Personal app, redirect URL `http://127.0.0.1:4873/kite/callback` | groww.in/trade-api/api-keys |
| Daily step (sessions end 6 AM) | Log in on zerodha.com | Approve the key, or type the authenticator code |

To place orders you also need a **static IP address** registered with each broker (an exchange rule since 1 April 2026).
Most home connections do not have one; ask your internet provider for a static IPv4 address. Viewing works from any connection.
The terminal always connects over IPv4, so register the IPv4 address at developers.kite.trade/profile and groww.in/trade-api/api-keys.

## Where each number comes from

| Data | Source |
|---|---|
| Zerodha holdings, positions, funds, orders, mutual funds, prices of shares you hold | Zerodha |
| Groww holdings, positions, funds, orders, live prices, depth, intraday charts | Groww |
| Prices Groww's plan will not give | Zerodha's price for the same share, else NSE's last close, labelled with its date |
| Company list, sectors, daily history, indices, filings | NSE public files |

A missing number shows as `--` and is left out of totals with a count, never treated as zero. Not available: Groww mutual funds
(not in its API), live prices for shares you do not hold without Groww's data plan, and F&O orders. NSE does not mark splits in its price
files, so overnight gaps beyond about 30% are treated as corporate actions; smaller bonuses are not detected.

## Safety

- Your broker password, PIN and OTP are never asked for.
- Keys and sessions are encrypted (scrypt, AES-256-GCM) in `~/.dalal-terminal/vault.json`. The passphrase is not stored and cannot be recovered; delete that file to start over.
- The server listens on 127.0.0.1 only, checks Host and Origin, and needs a per-tab session. Outbound requests go only to `api.kite.trade`, `api.groww.in` and `nsearchives.nseindia.com`.
- No third-party packages and no tracking.
- Orders: trading is locked until you re-enter the passphrase (15 minutes), each order is checked against your limits (₹10,000 and 20 a day to start), shown back to you, and sent once. If a broker's reply is lost, the terminal says the order may have gone through instead of retrying.
- `~/.dalal-terminal/orders.jsonl` records every order sent.

No software is completely safe. This cannot protect you from malware on your computer, and it has not had a professional security audit.

## Tests

```bash
npm test
```

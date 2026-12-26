# BankRelay Sandbox MCP Server

[![BankRelay Sandbox MCP Server on Glama](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox/badges/score.svg)](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)

A clean, zero-dependency, **strictly read-only** [Model Context Protocol (MCP)](https://modelcontextprotocol.io) sandbox server with sample EEA & Polish business banking data — built by **[BankRelay](https://bankrelay.io)** (listed on [Glama MCP Directory](https://glama.ai/mcp/servers/bankrelay/bankrelay-mcp-sandbox)).

Test AI finance workflows (account overview, multi-currency balances, PII-minimized transaction inspection, booked-only proforma/invoice reconciliation, and 30-day cashflow & recurring charge analysis) directly inside **Claude Desktop**, **Cursor**, or any MCP-compatible client using realistic synthetic fixtures for **mBank**, **PKO Bank Polski**, **ING**, **Revolut**, and **Wise** — no API keys or bank credentials required.

> **Connect your business account to your AI assistant.** BankRelay will match transfers to your invoices and answer questions about your company's money: read-only, with no access to payments.
>
> This sandbox is the free demo and runs on sample data. BankRelay is in early access: bank connections open at launch, through a licensed partner and only with the user's consent. People on the list get access first.
>
> **[Join early access at bankrelay.io](https://bankrelay.io)**
>
> Bank names only label sample accounts. They do not mean any partnership with, or approval by, these banks.

---

## Quick Start

Requires Git and Node.js `>=18`. No `npm install` needed. The sandbox is not published on npm, so run it from this repository.

1. Get the code:

```bash
git clone https://github.com/bankrelay/bankrelay-mcp-sandbox.git
```

2. Add this to your MCP configuration, with the full path to your copy:

```json
{
  "mcpServers": {
    "bankrelay-sandbox": {
      "command": "node",
      "args": ["/absolute/path/to/bankrelay-mcp-sandbox/src/server.mjs"]
    }
  }
}
```

Where the configuration goes:

- **Claude Desktop:** `claude_desktop_config.json`
- **Cursor:** `.cursor/mcp.json` (one project) or `~/.cursor/mcp.json` (all projects)

---

## Read-Only Tools (5)

Every tool is annotated with `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: false`.

| Tool | Description | Key Parameters |
| --- | --- | --- |
| `bank_list_accounts` | Lists connected synthetic EEA/Polish business accounts (`mBank`, `PKO Bank Polski`, `ING`, `Revolut`, `Wise`). | `institution?`, `currency?` |
| `bank_get_balances` | Returns booked, available, and pending-delta balances plus per-currency totals. | `account_id?`, `currency?` |
| `bank_list_transactions` | Lists transactions with optional booked-only filtering and PII-minimized redaction. | `account_id?`, `booked_only?`, `pii_minimized?`, `direction?`, `limit?` |
| `bank_match_proforma` | Reconciles a proforma/invoice by exact amount, currency, and reference against **booked** incoming transfers only. | `amount`, `currency`, `reference`, `account_id?` |
| `bank_cashflow_summary` | Computes 30-day inflows, outflows, and net cashflow by currency, plus automatic recurring charge detection. | `days?`, `account_id?`, `currency?`, `include_pending?` |

---

## How the Sandbox Handles Data

1. **Strictly Read-Only, Sample Data**
   - The server runs locally and reads only the sample data in this repository. It has no payment function, cannot make transfers, and cannot change any data.
   - Finance teams and SMB founders can use it to test how an AI assistant works with cashflow and invoice data, without using a real bank account.
2. **Optional PII-Minimized Mode (`pii_minimized: true`)**
   - When enabled on `bank_list_transactions`, counterparty names are pseudonymized into deterministic tokens (`COUNTERPARTY_<HASH>`), IBANs are masked to country code + last 4 digits (`PL****1234`), and emails/phone numbers/free-text personal data are stripped from remittance descriptions while preserving invoice references, amounts, currencies, and booking dates.
3. **Booked-Only Invoice & Proforma Matching Guard**
   - `bank_match_proforma` strictly reconciles against `BOOKED` incoming (`CREDIT`) transactions using exact amount, currency, and reference matching.
   - Pending/unsettled transfers are **never** marked reconciled; if a matching transfer is still `PENDING`, the tool returns `matched: false` (`UNMATCHED_PENDING_ONLY`) with an explicit guard note.

---

## Synthetic Sandbox Fixtures

The sandbox includes deterministic synthetic data across 5 sample EEA/Polish business accounts. Bank and company names are used only as labels and do not mean any partnership:

- **mBank** (`acc_mbank_pln`, `PLN`) — Operating account with booked & pending proforma payments, office rent, and accounting retainer
- **PKO Bank Polski** (`acc_pko_pln`, `PLN`) — VAT & tax reserve account
- **ING** (`acc_ing_eur`, `EUR`) — EU SEPA receivables account
- **Revolut** (`acc_revolut_usd`, `USD`) — Cloud & SaaS spend account (AWS, Google Workspace, Slack, pending card auth)
- **Wise** (`acc_wise_eur`, `EUR`) — Multi-currency treasury & contractor retainers

---

## Testing

Run the automated stdio JSON-RPC 2.0 test suite:

```bash
node test/server.test.mjs
```

---

## Early Access

**Can I connect my bank already?** Not yet. We are getting ready to launch read-only access to EEA & Polish business accounts, through a licensed partner and only with the user's consent. Sign up and we will let you know when we launch. You can try the sandbox today.

👉 **Join early access:** [https://bankrelay.io](https://bankrelay.io)

## License

[MIT](./LICENSE) © 2026 BankRelay

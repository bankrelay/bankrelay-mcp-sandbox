#!/usr/bin/env node
/**
 * BankRelay Sandbox MCP Server
 * Zero-dependency Node.js ESM stdio JSON-RPC 2.0 server exposing 5 read-only
 * Account Information Service (AIS) tools backed by synthetic EEA/Polish bank fixtures.
 *
 * Homepage: https://bankrelay.io
 * License: MIT
 */

import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import {
  ACCOUNTS,
  BALANCES,
  SANDBOX_ANCHOR_DATE,
  SANDBOX_AS_OF,
  TRANSACTIONS,
} from "./fixtures.mjs";

const SERVER_NAME = "bankrelay-sandbox-mcp";
const SERVER_VERSION = "0.1.0";
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const TOOLS = [
  {
    name: "bank_list_accounts",
    description:
      "List connected read-only EEA & Polish business bank accounts (mBank, PKO Bank Polski, ING, Revolut, Wise) in the BankRelay sandbox.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        institution: {
          type: "string",
          description:
            "Optional case-insensitive institution filter (e.g., 'mBank', 'PKO', 'ING', 'Revolut', 'Wise').",
        },
        currency: {
          type: "string",
          description: "Optional 3-letter ISO currency code filter (e.g., 'PLN', 'EUR', 'USD').",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "bank_get_balances",
    description:
      "Get booked, available, and pending-delta balances for one account or all connected sandbox accounts.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        account_id: {
          type: "string",
          description: "Optional account_id from bank_list_accounts (e.g., 'acc_mbank_pln').",
        },
        currency: {
          type: "string",
          description: "Optional 3-letter ISO currency code filter (e.g., 'PLN', 'EUR', 'USD').",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "bank_list_transactions",
    description:
      "List bank transactions with optional booked-only filtering and PII-minimized redaction mode for privacy-safe LLM context.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        account_id: {
          type: "string",
          description: "Optional account_id to filter transactions.",
        },
        booked_only: {
          type: "boolean",
          description: "When true, excludes PENDING transactions and returns only BOOKED items.",
          default: false,
        },
        pii_minimized: {
          type: "boolean",
          description:
            "When true, pseudonymizes counterparty names, masks IBANs to last 4 digits, and strips emails/phones from remittance descriptions while preserving invoice references.",
          default: false,
        },
        direction: {
          type: "string",
          enum: ["ALL", "CREDIT", "DEBIT"],
          description: "Optional transaction direction filter.",
          default: "ALL",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 200,
          description: "Maximum number of transactions to return (default 50).",
          default: 50,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "bank_match_proforma",
    description:
      "Reconcile a proforma or invoice against incoming bank transfers using exact amount, currency, and reference matching. Enforces a strict booked-only guard: pending/unsettled transfers are never matched.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Expected positive invoice/proforma amount (e.g., 12500.00).",
        },
        currency: {
          type: "string",
          description: "3-letter ISO currency code (e.g., 'PLN', 'EUR', 'USD').",
        },
        reference: {
          type: "string",
          description: "Proforma or invoice reference number (e.g., 'PF/2026/11/0042').",
        },
        account_id: {
          type: "string",
          description: "Optional account_id to restrict reconciliation search.",
        },
      },
      required: ["amount", "currency", "reference"],
      additionalProperties: false,
    },
  },
  {
    name: "bank_cashflow_summary",
    description:
      "Compute 30-day inflows, outflows, and net cashflow grouped by currency, plus automatic recurring charge detection.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      properties: {
        days: {
          type: "integer",
          minimum: 1,
          maximum: 90,
          description: "Lookback window in days ending at the sandbox anchor date (default 30).",
          default: 30,
        },
        account_id: {
          type: "string",
          description: "Optional account_id to scope cashflow and recurring charge detection.",
        },
        currency: {
          type: "string",
          description: "Optional 3-letter ISO currency filter.",
        },
        include_pending: {
          type: "boolean",
          description: "Include pending transactions in cashflow totals (default false; booked-only).",
          default: false,
        },
      },
      additionalProperties: false,
    },
  },
];

// --- Helpers ---

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function pseudonymizeCounterparty(name) {
  if (!name) return "COUNTERPARTY_UNKNOWN";
  const digest = createHash("sha256").update(name).digest("hex").slice(0, 8).toUpperCase();
  return `COUNTERPARTY_${digest}`;
}

function maskIban(iban) {
  if (!iban || typeof iban !== "string") return null;
  const clean = iban.replace(/\s+/g, "");
  if (clean.length <= 6) return "****";
  return `${clean.slice(0, 2)}****${clean.slice(-4)}`;
}

function minimizeRemittance(tx) {
  const ref = tx.reference ? `ref:${tx.reference}` : "ref:NONE";
  const cat = tx.category || "UNCATEGORIZED";
  return `[PII_MINIMIZED ${cat} ${ref}]`;
}

function applyPiiMinimization(tx) {
  return {
    ...tx,
    counterparty_name: pseudonymizeCounterparty(tx.counterparty_name),
    counterparty_iban: maskIban(tx.counterparty_iban),
    remittance_info: minimizeRemittance(tx),
    pii_minimized: true,
  };
}

function parseIsoDate(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`);
}

function addDaysIso(dateStr, days) {
  const d = parseIsoDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDays(dateA, dateB) {
  const ms = parseIsoDate(dateB).getTime() - parseIsoDate(dateA).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

function normalizeRef(str) {
  return String(str || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

// --- Tool Implementations ---

function handleListAccounts(args = {}) {
  const institutionFilter = args.institution ? String(args.institution).toLowerCase() : null;
  const currencyFilter = args.currency ? String(args.currency).toUpperCase() : null;

  const accounts = ACCOUNTS.filter((acc) => {
    if (
      institutionFilter &&
      !acc.institution.toLowerCase().includes(institutionFilter) &&
      !acc.institution_full_name.toLowerCase().includes(institutionFilter)
    ) {
      return false;
    }
    if (currencyFilter && acc.currency !== currencyFilter) {
      return false;
    }
    return true;
  });

  return {
    sandbox: true,
    access_scope: "AIS_READ_ONLY",
    as_of: SANDBOX_AS_OF,
    count: accounts.length,
    accounts,
  };
}

function handleGetBalances(args = {}) {
  const accountId = args.account_id ? String(args.account_id) : null;
  const currencyFilter = args.currency ? String(args.currency).toUpperCase() : null;

  if (accountId && !BALANCES[accountId]) {
    throw new Error(`Unknown account_id: ${accountId}`);
  }

  const items = Object.values(BALANCES).filter((b) => {
    if (accountId && b.account_id !== accountId) return false;
    if (currencyFilter && b.currency !== currencyFilter) return false;
    return true;
  });

  const totalsByCurrency = {};
  for (const item of items) {
    if (!totalsByCurrency[item.currency]) {
      totalsByCurrency[item.currency] = {
        currency: item.currency,
        booked: 0,
        available: 0,
        pending_delta: 0,
      };
    }
    totalsByCurrency[item.currency].booked = round2(
      totalsByCurrency[item.currency].booked + item.booked
    );
    totalsByCurrency[item.currency].available = round2(
      totalsByCurrency[item.currency].available + item.available
    );
    totalsByCurrency[item.currency].pending_delta = round2(
      totalsByCurrency[item.currency].pending_delta + item.pending_delta
    );
  }

  return {
    sandbox: true,
    as_of: SANDBOX_AS_OF,
    count: items.length,
    balances: items,
    totals_by_currency: Object.values(totalsByCurrency),
  };
}

function handleListTransactions(args = {}) {
  const accountId = args.account_id ? String(args.account_id) : null;
  const bookedOnly = Boolean(args.booked_only);
  const piiMinimized = Boolean(args.pii_minimized);
  const direction = args.direction ? String(args.direction).toUpperCase() : "ALL";
  const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 200) : 50;

  if (accountId && !BALANCES[accountId]) {
    throw new Error(`Unknown account_id: ${accountId}`);
  }
  if (!["ALL", "CREDIT", "DEBIT"].includes(direction)) {
    throw new Error(`Invalid direction: ${direction}. Expected ALL, CREDIT, or DEBIT.`);
  }

  let filtered = TRANSACTIONS.filter((tx) => {
    if (accountId && tx.account_id !== accountId) return false;
    if (bookedOnly && tx.status !== "BOOKED") return false;
    if (direction !== "ALL" && tx.direction !== direction) return false;
    return true;
  });

  filtered.sort((a, b) => b.booking_date.localeCompare(a.booking_date));
  filtered = filtered.slice(0, limit);

  const transactions = piiMinimized ? filtered.map(applyPiiMinimization) : filtered;

  return {
    sandbox: true,
    as_of: SANDBOX_AS_OF,
    filters: {
      account_id: accountId,
      booked_only: bookedOnly,
      pii_minimized: piiMinimized,
      direction,
      limit,
    },
    count: transactions.length,
    transactions,
  };
}

function handleMatchProforma(args = {}) {
  const amount = Number(args.amount);
  const currency = typeof args.currency === "string" ? args.currency.trim().toUpperCase() : "";
  const reference = typeof args.reference === "string" ? args.reference.trim() : "";
  const accountId = args.account_id ? String(args.account_id) : null;

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Parameter 'amount' must be a positive number.");
  }
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error("Parameter 'currency' must be a 3-letter ISO currency code (e.g., PLN, EUR, USD).");
  }
  if (!reference) {
    throw new Error("Parameter 'reference' must be a non-empty string.");
  }
  if (accountId && !BALANCES[accountId]) {
    throw new Error(`Unknown account_id: ${accountId}`);
  }

  const targetRef = normalizeRef(reference);
  const targetAmount = round2(amount);

  const candidates = TRANSACTIONS.filter((tx) => {
    if (accountId && tx.account_id !== accountId) return false;
    if (tx.direction !== "CREDIT") return false;
    if (tx.currency !== currency) return false;
    if (round2(tx.amount) !== targetAmount) return false;

    const txRef = normalizeRef(tx.reference);
    const txRemit = normalizeRef(tx.remittance_info);
    return txRef === targetRef || txRemit.includes(targetRef);
  });

  const bookedMatches = candidates.filter((tx) => tx.status === "BOOKED");
  const pendingMatches = candidates.filter((tx) => tx.status !== "BOOKED");

  if (bookedMatches.length > 0) {
    const match = bookedMatches[0];
    return {
      sandbox: true,
      policy: "BOOKED_ONLY_EXACT_MATCH",
      matched: true,
      reconciliation_status: "MATCHED_BOOKED",
      query: { amount: targetAmount, currency, reference, account_id: accountId },
      match: {
        transaction_id: match.transaction_id,
        account_id: match.account_id,
        institution: match.institution,
        booking_date: match.booking_date,
        value_date: match.value_date,
        status: match.status,
        amount: match.amount,
        currency: match.currency,
        reference: match.reference,
        counterparty_name: match.counterparty_name,
      },
      pending_candidates_excluded: pendingMatches.length,
    };
  }

  const pendingOnly = pendingMatches.length > 0;
  return {
    sandbox: true,
    policy: "BOOKED_ONLY_EXACT_MATCH",
    matched: false,
    reconciliation_status: pendingOnly ? "UNMATCHED_PENDING_ONLY" : "UNMATCHED",
    query: { amount: targetAmount, currency, reference, account_id: accountId },
    match: null,
    pending_candidates_excluded: pendingMatches.length,
    guard_note: pendingOnly
      ? "Booked-only reconciliation guard active: matching transfer is still PENDING and cannot be marked reconciled until BOOKED."
      : "No booked incoming transfer matched exact amount, currency, and reference.",
  };
}

function handleCashflowSummary(args = {}) {
  const days = Number.isInteger(args.days) ? Math.min(Math.max(args.days, 1), 90) : 30;
  const accountId = args.account_id ? String(args.account_id) : null;
  const currencyFilter = args.currency ? String(args.currency).toUpperCase() : null;
  const includePending = Boolean(args.include_pending);

  if (accountId && !BALANCES[accountId]) {
    throw new Error(`Unknown account_id: ${accountId}`);
  }

  const windowEnd = SANDBOX_ANCHOR_DATE;
  const windowStart = addDaysIso(windowEnd, -(days - 1));

  const inWindow = TRANSACTIONS.filter((tx) => {
    if (accountId && tx.account_id !== accountId) return false;
    if (currencyFilter && tx.currency !== currencyFilter) return false;
    if (!includePending && tx.status !== "BOOKED") return false;
    return tx.booking_date >= windowStart && tx.booking_date <= windowEnd;
  });

  const byCurrency = {};
  for (const tx of inWindow) {
    if (!byCurrency[tx.currency]) {
      byCurrency[tx.currency] = {
        currency: tx.currency,
        inflows: 0,
        outflows: 0,
        net: 0,
        transaction_count: 0,
      };
    }
    const bucket = byCurrency[tx.currency];
    bucket.transaction_count += 1;
    if (tx.amount >= 0) {
      bucket.inflows = round2(bucket.inflows + tx.amount);
    } else {
      bucket.outflows = round2(bucket.outflows + Math.abs(tx.amount));
    }
    bucket.net = round2(bucket.inflows - bucket.outflows);
  }

  // Recurring outgoing charge detection over booked debits
  const debits = TRANSACTIONS.filter((tx) => {
    if (accountId && tx.account_id !== accountId) return false;
    if (currencyFilter && tx.currency !== currencyFilter) return false;
    if (tx.status !== "BOOKED") return false;
    if (tx.direction !== "DEBIT") return false;
    return tx.booking_date <= windowEnd;
  });

  const groups = new Map();
  for (const tx of debits) {
    const key = `${tx.account_id}|${tx.counterparty_name}|${tx.currency}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  const recurringCharges = [];
  for (const txs of groups.values()) {
    if (txs.length < 2) continue;
    txs.sort((a, b) => a.booking_date.localeCompare(b.booking_date));

    const intervals = [];
    for (let i = 1; i < txs.length; i += 1) {
      intervals.push(diffDays(txs[i - 1].booking_date, txs[i].booking_date));
    }
    const avgInterval = Math.round(intervals.reduce((s, v) => s + v, 0) / intervals.length);

    let cadence = "RECURRING";
    if (avgInterval >= 25 && avgInterval <= 35) cadence = "MONTHLY";
    else if (avgInterval >= 12 && avgInterval <= 16) cadence = "BIWEEKLY";
    else if (avgInterval >= 6 && avgInterval <= 8) cadence = "WEEKLY";

    const avgAmount = round2(
      txs.reduce((sum, tx) => sum + Math.abs(tx.amount), 0) / txs.length
    );
    const latest = txs[txs.length - 1];

    recurringCharges.push({
      counterparty_name: latest.counterparty_name,
      account_id: latest.account_id,
      institution: latest.institution,
      currency: latest.currency,
      category: latest.category,
      cadence,
      average_interval_days: avgInterval,
      occurrences: txs.length,
      average_amount: avgAmount,
      last_charge_date: latest.booking_date,
      estimated_next_date: addDaysIso(latest.booking_date, avgInterval),
    });
  }

  recurringCharges.sort((a, b) => b.average_amount - a.average_amount);

  return {
    sandbox: true,
    as_of: SANDBOX_AS_OF,
    window: {
      days,
      start_date: windowStart,
      end_date: windowEnd,
      booked_only: !includePending,
    },
    cashflow_by_currency: Object.values(byCurrency),
    recurring_charges: recurringCharges,
  };
}

function executeTool(name, args) {
  switch (name) {
    case "bank_list_accounts":
      return handleListAccounts(args);
    case "bank_get_balances":
      return handleGetBalances(args);
    case "bank_list_transactions":
      return handleListTransactions(args);
    case "bank_match_proforma":
      return handleMatchProforma(args);
    case "bank_cashflow_summary":
      return handleCashflowSummary(args);
    default:
      return null;
  }
}

// --- JSON-RPC 2.0 Stdio Transport ---

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  writeMessage({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  writeMessage({ jsonrpc: "2.0", id, error: err });
}

function handleMessage(msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    sendError(null, -32600, "Invalid Request: expected JSON-RPC 2.0 object.");
    return;
  }

  const { id, method, params } = msg;
  const isNotification = id === undefined;

  if (typeof method !== "string") {
    if (!isNotification) sendError(id, -32600, "Invalid Request: missing method.");
    return;
  }

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return;
  }

  if (method === "initialize") {
    const requestedVersion = params?.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
      ? requestedVersion
      : DEFAULT_PROTOCOL_VERSION;

    sendResult(id, {
      protocolVersion,
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
      serverInfo: {
        name: SERVER_NAME,
        version: SERVER_VERSION,
      },
    });
    return;
  }

  if (method === "ping") {
    sendResult(id, {});
    return;
  }

  if (method === "tools/list") {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const toolArgs = params?.arguments ?? {};

    if (typeof toolName !== "string") {
      sendError(id, -32602, "Invalid params: 'name' must be a string.");
      return;
    }

    const exists = TOOLS.some((t) => t.name === toolName);
    if (!exists) {
      sendError(id, -32602, `Unknown tool: ${toolName}`);
      return;
    }

    try {
      const payload = executeTool(toolName, toolArgs);
      sendResult(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(payload, null, 2),
          },
        ],
        isError: false,
      });
    } catch (err) {
      sendResult(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { error: err instanceof Error ? err.message : String(err) },
              null,
              2
            ),
          },
        ],
        isError: true,
      });
    }
    return;
  }

  if (!isNotification) {
    sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    handleMessage(parsed);
  } catch {
    sendError(null, -32700, "Parse error: invalid JSON.");
  }
});

process.stdin.on("end", () => {
  process.exit(0);
});

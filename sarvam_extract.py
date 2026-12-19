"""Extract transactions from a bank statement PDF with Sarvam Document AI.

Usage: python sarvam_extract.py statements/my-statement.pdf [language]
language is a BCP-47 code for the statement's language (default en-IN; e.g. hi-IN).
Reads SARVAM_API_KEY from the environment or ./.env.
"""
import json
import os
import sys
import time
from pathlib import Path

from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

env_file = Path(__file__).with_name(".env")
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

if not os.environ.get("SARVAM_API_KEY"):
    raise SystemExit("SARVAM_API_KEY is not set. Put it in .env first.")
if len(sys.argv) < 2:
    raise SystemExit(__doc__)

pdf = Path(sys.argv[1])
language = sys.argv[2] if len(sys.argv) > 2 else "en-IN"

schema = {
    "type": "object",
    "properties": {
        "bank_name": {"type": "string", "description": "Name of the bank that issued the statement"},
        "statement_currency": {"type": "string", "description": "Currency of the account, as a 3-letter ISO code such as INR or USD"},
        "transactions": {
            "type": "array",
            "description": "Every transaction row in the statement, in the order listed, across all pages",
            "items": {
                "type": "object",
                "properties": {
                    "date": {"type": "string", "description": "Transaction date, as YYYY-MM-DD"},
                    "description": {"type": "string", "description": "Narration or description exactly as printed, including merchant name"},
                    "amount": {"type": "number", "description": "Transaction amount as printed, digits only, always positive"},
                    "currency": {"type": "string", "description": "Currency of this transaction as a 3-letter ISO code; same as the account currency unless a foreign currency is shown"},
                    "original_amount": {"type": "number", "description": "For a foreign-currency transaction, the amount in the original foreign currency as printed in the description (e.g. 49.99 from 'USD 49.99 @ 84.10'), digits only; null if none"},
                    "original_currency": {"type": "string", "description": "For a foreign-currency transaction, the 3-letter ISO code of the original foreign currency (e.g. USD, EUR, AED, JPY, GBP); null if none"},
                    "direction": {"type": "string", "enum": ["debit", "credit"], "description": "debit if money left the account, credit if it came in"},
                    "balance": {"type": "number", "description": "Running balance after this transaction, digits only, if printed"},
                },
            },
        },
    },
}

client = SarvamAI(api_subscription_key=os.environ["SARVAM_API_KEY"])
TERMINAL = {"completed", "partially_completed", "failed", "rejected"}

try:
    with pdf.open("rb") as f:
        job = client.doc_ai.extract(
            file=[(pdf.name, f, "application/pdf")],
            schema=json.dumps(schema),
            language=language,
            output_format="json",
            mode="basic",  # "advanced" reads the whole statement in context; slower and costs more
        )
    print(f"job {job.job_id} submitted", file=sys.stderr)

    while True:
        st = client.doc_ai.get_status(job_id=job.job_id)
        print(f"status={st.status} pages={st.usage.pages_processed}/{st.usage.pages_total}", file=sys.stderr)
        if st.status in TERMINAL:
            break
        time.sleep(5)

    if st.status not in ("completed", "partially_completed"):
        raise SystemExit(f"job did not complete: {st.status}")

    results = client.doc_ai.get_results(job_id=job.job_id)
    print(json.dumps(results.result, indent=2, ensure_ascii=False))
except FileNotFoundError:
    raise SystemExit(f"PDF not found: {pdf}")
except ApiError as e:
    raise SystemExit(f"API error {e.status_code}: {e.body}")

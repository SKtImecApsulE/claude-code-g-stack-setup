"""One Sarvam chat completion. Reads SARVAM_API_KEY from the environment or ./.env."""
import os
from pathlib import Path

from sarvamai import SarvamAI

# Load ./.env into the environment (stdlib only; existing env vars win).
env_file = Path(__file__).with_name(".env")
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

api_key = os.environ.get("SARVAM_API_KEY")
if not api_key:
    raise SystemExit("SARVAM_API_KEY is not set. Put it in .env first.")

client = SarvamAI(api_subscription_key=api_key)
response = client.chat.completions(
    model="sarvam-105b-conversations",
    messages=[{"role": "user", "content": "Say hello in Hindi and English, in one line."}],
)
print(response.choices[0].message.content)

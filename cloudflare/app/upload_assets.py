"""Upload ../../dist to the KV namespace the app Worker serves static files from.
Usage: python3 upload_assets.py  (run after `npx vite build`)."""
import base64, json, os, pathlib, subprocess, tempfile

ACCOUNT = "ecfc53168fec663349632a3fb8a9c1e8"
NAMESPACE = "ea505730e9694ac7b85283919e07d285"
DIST = pathlib.Path(__file__).resolve().parents[2] / "dist"
URL = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/storage/kv/namespaces/{NAMESPACE}/bulk"

files = [p for p in DIST.rglob("*") if p.is_file()]
batch, size = [], 0
def flush():
    global batch, size
    if not batch: return
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as t:
        json.dump(batch, t)
    cmd = ["curl", "-s", "-X", "PUT", URL, "-H", "Content-Type: application/json"]
    token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if token:
        cmd += ["-H", "Authorization: Bearer " + token]
    out = subprocess.run(cmd + ["--data-binary", "@" + t.name], capture_output=True, text=True).stdout
    pathlib.Path(t.name).unlink()
    print(len(batch), "files ->", json.loads(out).get("success"))
    batch, size = [], 0
for p in files:
    data = base64.b64encode(p.read_bytes()).decode()
    if size + len(data) > 40_000_000: flush()
    batch.append({"key": "/" + p.relative_to(DIST).as_posix(), "value": data, "base64": True})
    size += len(data)
flush()
